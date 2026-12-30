import type { LoggerMessage, Worker } from "tesseract.js";
import type { ParsedSlipData } from "../types";
import { extractTimestampFromFilename } from "./folderWatcher";
import {
  CAREFUL_PREPARE,
  FAST_PREPARE,
  encodePgm,
  flattenBackground,
  planBands,
  removePictures,
  rgbaToGray,
  type GrayImage,
  type PrepareOptions,
} from "./slipImage";
import { parseSlipText } from "./slipParser";

export interface SlipOcrProgress {
  percent: number;
  stage: string;
}

type ProgressListener = (progress: SlipOcrProgress) => void;

const FAST_LANG_PATH = "https://tessdata.projectnaptha.com/4.0.0_fast";
const OCR_LANG = "tha+eng";
const IDLE_TERMINATE_DESKTOP_MS = 3 * 60 * 1000;
const IDLE_TERMINATE_MOBILE_MS = 45 * 1000;
const READING_STAGE = "กำลังอ่านสลิป";

function describeLoading(msg: LoggerMessage): SlipOcrProgress | null {
  const p = typeof msg.progress === "number" ? Math.max(0, Math.min(1, msg.progress)) : 0;
  switch (msg.status) {
    case "loading tesseract core":
      return { percent: Math.round(5 + p * 15), stage: "กำลังเปิดตัวอ่านสลิป" };
    case "loading language traineddata":
      return { percent: Math.round(20 + p * 25), stage: "กำลังโหลดภาษาไทย (ครั้งแรกเท่านั้น)" };
    case "initializing api":
      return { percent: Math.round(45 + p * 5), stage: "กำลังเปิดตัวอ่านสลิป" };
    default:
      return null;
  }
}

async function decodeImageToDrawable(
  file: Blob
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("ไม่สามารถเปิดไฟล์รูปภาพนี้ได้"));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function prepareSlipImage(
  file: Blob,
  options: PrepareOptions = FAST_PREPARE
): Promise<GrayImage> {
  const drawable = await decodeImageToDrawable(file);
  const canvas = document.createElement("canvas");
  try {
    // Small pictures (LINE copies, thumbnails) are enlarged a little: thin Thai marks need the pixels.
    const scale = Math.min(options.maxWidth / drawable.width, options.maxHeight / drawable.height, 1.5);
    const width = Math.max(1, Math.round(drawable.width * scale));
    const height = Math.max(1, Math.round(drawable.height * scale));
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      throw new Error("เบราว์เซอร์นี้เปิดรูปสลิปไม่ได้");
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    drawable.draw(ctx, width, height);

    const gray = rgbaToGray(ctx.getImageData(0, 0, width, height).data);
    const image = flattenBackground(gray, width, height);
    if (options.removePictures) removePictures(image);
    return image;
  } finally {
    drawable.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}

// ---------------------------------------------------------------------------
// Reader engine: a few warm workers share one queue, so the two halves of a single
// slip run side by side and a batch keeps every worker busy.
// ---------------------------------------------------------------------------

interface Job {
  image: Blob;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
}

const workers: Worker[] = [];
const idleWorkers: Worker[] = [];
const queue: Job[] = [];
let startingWorkers = 0;
let targetWorkers = 0;
let startError: unknown = null;
let generation = 0;
let loadingListener: ProgressListener | undefined;
let idleTimerId: number | null = null;
let activeReads = 0;
let pagehideHooked = false;

export function getReaderCount(batchSize: number): number {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const cores = typeof nav?.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 4;
  const memoryGb = (nav as (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory;
  const isPhone = typeof window !== "undefined" && window.innerWidth < 768;
  // Phones and Android WebView run one WASM worker to avoid 150-250MB memory pressure and UI jank.
  if (isPhone || cores < 4 || (memoryGb !== undefined && memoryGb < 4)) return 1;
  return batchSize > 1 && cores >= 8 ? 3 : 2;
}

async function startWorker(): Promise<void> {
  const startedIn = generation;
  startingWorkers += 1;
  try {
    const { createWorker, OEM, PSM } = await loadTesseract();
    const worker = await createWorker(OCR_LANG, OEM.LSTM_ONLY, {
      langPath: FAST_LANG_PATH,
      logger: (msg: LoggerMessage) => {
        const progress = describeLoading(msg);
        if (progress) loadingListener?.(progress);
      },
    });
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      user_defined_dpi: "150",
    });
    if (startedIn !== generation) {
      await worker.terminate().catch(() => {});
      return;
    }
    startError = null;
    workers.push(worker);
    idleWorkers.push(worker);
  } catch (err) {
    if (startedIn === generation) startError = err;
  } finally {
    if (startedIn === generation) {
      startingWorkers -= 1;
      runQueue();
    }
  }
}

type TesseractModule = Pick<typeof import("tesseract.js"), "createWorker" | "OEM" | "PSM">;
let tesseractPromise: Promise<TesseractModule> | null = null;

function loadTesseract(): Promise<TesseractModule> {
  tesseractPromise ??= import("tesseract.js")
    // Its ESM file only has a default export; bundlers may or may not unwrap it.
    .then((mod) => ("createWorker" in mod ? mod : (mod as { default: TesseractModule }).default))
    .catch((err: unknown) => {
      tesseractPromise = null;
      throw err;
    });
  return tesseractPromise;
}

function ensureWorkers(count: number): void {
  targetWorkers = Math.max(targetWorkers, count);
  while (workers.length + startingWorkers < targetWorkers) {
    void startWorker();
  }
}

function runQueue(): void {
  while (queue.length > 0 && idleWorkers.length > 0) {
    const job = queue.shift() as Job;
    const worker = idleWorkers.pop() as Worker;
    worker
      .recognize(job.image, {}, { text: true, blocks: false, hocr: false, tsv: false })
      .then((result) => job.resolve(result.data.text ?? ""), job.reject)
      .finally(() => {
        if (workers.includes(worker)) {
          idleWorkers.push(worker);
          runQueue();
        }
      });
  }
  // Every reader failed to start (offline on first use, for example): report it instead of hanging.
  if (queue.length > 0 && workers.length === 0 && startingWorkers === 0) {
    targetWorkers = 0;
    for (const job of queue.splice(0)) {
      job.reject(startError ?? new Error("เปิดตัวอ่านสลิปไม่สำเร็จ ลองเช็กอินเทอร์เน็ตแล้วลองใหม่"));
    }
  }
}

function recognize(image: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    queue.push({ image, resolve, reject });
    ensureWorkers(1);
    runQueue();
  });
}

function scheduleIdleCleanup(): void {
  if (typeof window === "undefined") return;
  if (idleTimerId !== null) window.clearTimeout(idleTimerId);
  const isPhone = window.innerWidth < 768;
  idleTimerId = window.setTimeout(() => {
    if (activeReads === 0) void terminateWarmOcrWorker();
  }, isPhone ? IDLE_TERMINATE_MOBILE_MS : IDLE_TERMINATE_DESKTOP_MS);
}

export async function terminateWarmOcrWorker(): Promise<void> {
  if (idleTimerId !== null && typeof window !== "undefined") {
    window.clearTimeout(idleTimerId);
    idleTimerId = null;
  }
  generation += 1;
  startingWorkers = 0;
  targetWorkers = 0;
  idleWorkers.length = 0;
  const closing = workers.splice(0);
  for (const job of queue.splice(0)) job.reject(new Error("หยุดอ่านสลิปแล้ว"));
  await Promise.all(closing.map((worker) => worker.terminate().catch(() => {})));
}

function hookPagehide(): void {
  if (pagehideHooked || typeof window === "undefined") return;
  pagehideHooked = true;
  window.addEventListener("pagehide", () => {
    void terminateWarmOcrWorker();
  });
}

async function readImage(
  image: GrayImage,
  parts: 1 | 2,
  onPartDone?: (done: number, total: number) => void
): Promise<string> {
  const bands = planBands(image, parts);
  let done = 0;
  const texts = await Promise.all(
    bands.map(async ([from, to]) => {
      const text = await recognize(encodePgm(image, from, to));
      done += 1;
      onPartDone?.(done, bands.length);
      return text.trimEnd();
    })
  );
  return texts.join("\n");
}

async function readSlip(file: Blob, onProgress?: ProgressListener): Promise<ParsedSlipData> {
  const startedAt = performance.now();
  activeReads += 1;
  if (onProgress) loadingListener = onProgress;
  try {
    onProgress?.({ percent: 5, stage: READING_STAGE });
    const parts = targetWorkers > 1 ? 2 : 1;
    const fallbackDate = resolveFallbackDateFromFile(file);

    let rawText = await readImage(await prepareSlipImage(file), parts, (done, total) =>
      onProgress?.({ percent: Math.round(50 + (done / total) * 45), stage: READING_STAGE })
    );
    let parsed = await parseSlipText(rawText, fallbackDate);

    if (parsed.amount === null) {
      onProgress?.({ percent: 60, stage: "ยังไม่เจอยอดเงิน กำลังอ่านซ้ำให้ละเอียดขึ้น" });
      const carefulText = await readImage(await prepareSlipImage(file, CAREFUL_PREPARE), parts);
      const careful = await parseSlipText(carefulText, fallbackDate);
      if (careful.amount !== null) {
        rawText = carefulText;
        parsed = careful;
      }
    }

    const durationMs = Math.round(performance.now() - startedAt);
    onProgress?.({ percent: 100, stage: `อ่านเสร็จใน ${(durationMs / 1000).toFixed(1)} วินาที` });
    return {
      ...parsed,
      dateDetected: parsed.dateDetected || (file instanceof File && Boolean(file.lastModified)),
      rawText,
      durationMs,
    };
  } finally {
    activeReads -= 1;
    if (loadingListener === onProgress) loadingListener = undefined;
    if (activeReads === 0) scheduleIdleCleanup();
  }
}

export interface ParallelOcrPool {
  concurrency: number;
  readSlip: (file: Blob, onProgress?: ProgressListener) => Promise<ParsedSlipData>;
  release: () => Promise<void>;
}

/** Opens the shared readers for a batch. A third reader is added on desktop only and closed afterwards. */
export function openParallelOcrPool(batchSize: number): ParallelOcrPool {
  hookPagehide();
  const readers = getReaderCount(batchSize);
  ensureWorkers(readers);
  return {
    concurrency: Math.min(batchSize, readers),
    readSlip,
    async release() {
      const keep = getReaderCount(1);
      targetWorkers = Math.min(targetWorkers, keep);
      const extra: Worker[] = [];
      while (workers.length > keep && idleWorkers.length > 0) {
        const worker = idleWorkers.pop() as Worker;
        workers.splice(workers.indexOf(worker), 1);
        extra.push(worker);
      }
      await Promise.all(extra.map((worker) => worker.terminate().catch(() => {})));
    },
  };
}

/** Loads the readers ahead of time so the first slip does not wait for them. */
export function prewarmSlipOcr(): void {
  if (typeof window === "undefined") return;
  hookPagehide();
  ensureWorkers(getReaderCount(1));
  scheduleIdleCleanup();
}

function resolveFallbackDateFromFile(file: Blob): Date {
  if (file instanceof File) {
    const fromName = extractTimestampFromFilename(file.name);
    if (fromName !== null) {
      return new Date(fromName);
    }
    if (file.lastModified && file.lastModified > Date.UTC(2015, 0, 1)) {
      return new Date(file.lastModified);
    }
  }
  return new Date();
}

export async function readSlipLocally(file: Blob, onProgress?: ProgressListener): Promise<ParsedSlipData> {
  return openParallelOcrPool(1).readSlip(file, onProgress);
}
