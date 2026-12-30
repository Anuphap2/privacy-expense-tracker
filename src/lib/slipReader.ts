import { createWorker, OEM, PSM, type LoggerMessage, type Worker } from "tesseract.js";
import type { ParsedSlipData } from "../types";
import { extractTimestampFromFilename } from "./folderWatcher";
import { parseSlipText } from "./slipParser";

export interface SlipOcrProgress {
  percent: number;
  stage: string;
}

const FAST_LANG_PATH = "https://tessdata.projectnaptha.com/4.0.0_fast";
const OCR_LANG = "tha+eng";
const MAX_IMAGE_WIDTH = 540;
const MAX_IMAGE_HEIGHT = 1200;
const IDLE_TERMINATE_MS = 3 * 60 * 1000;

function mapLoggerToProgress(msg: LoggerMessage): SlipOcrProgress {
  const p = typeof msg.progress === "number" ? Math.max(0, Math.min(1, msg.progress)) : 0;
  switch (msg.status) {
    case "loading tesseract core":
      return { percent: Math.round(5 + p * 15), stage: "กำลังโหลดเอนจิน OCR..." };
    case "initializing tesseract":
      return { percent: Math.round(20 + p * 10), stage: "กำลังเตรียมเอนจิน OCR..." };
    case "loading language traineddata":
      return { percent: Math.round(30 + p * 20), stage: "กำลังโหลดโมเดล Fast OCR..." };
    case "initializing api":
      return { percent: Math.round(50 + p * 10), stage: "กำลังตั้งค่าตัวอ่านข้อความ..." };
    case "recognizing text":
      return { percent: Math.round(60 + p * 38), stage: "กำลังอ่านยอดเงินจากสลิป..." };
    default:
      return { percent: Math.round(10 + p * 50), stage: "กำลังประมวลผลสลิปบนเครื่อง..." };
  }
}

function computeOtsuThreshold(histogram: Uint32Array, totalPixels: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i += 1) {
    sum += i * histogram[i];
  }

  let sumBackground = 0;
  let weightBackground = 0;
  let maxVariance = -1;
  let threshold = 165;

  for (let i = 0; i < 256; i += 1) {
    weightBackground += histogram[i];
    if (weightBackground === 0) continue;

    const weightForeground = totalPixels - weightBackground;
    if (weightForeground === 0) break;

    sumBackground += i * histogram[i];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const diff = meanBackground - meanForeground;
    const variance = weightBackground * weightForeground * diff * diff;

    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = i;
    }
  }

  return Math.max(110, Math.min(215, threshold));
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

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("ไม่สามารถสร้างภาพสำหรับ OCR ได้"));
      }
    }, "image/png");
  });
}

export async function preprocessSlipImage(file: Blob): Promise<Blob> {
  const drawable = await decodeImageToDrawable(file);
  const canvas = document.createElement("canvas");

  try {
    const widthScale = drawable.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / drawable.width : 1;
    const heightScale = drawable.height > MAX_IMAGE_HEIGHT ? MAX_IMAGE_HEIGHT / drawable.height : 1;
    const scale = Math.min(widthScale, heightScale);

    const targetWidth = Math.max(1, Math.round(drawable.width * scale));
    const targetHeight = Math.max(1, Math.round(drawable.height * scale));

    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      throw new Error("เบราว์เซอร์ไม่รองรับ HTML5 Canvas 2D");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    drawable.draw(ctx, targetWidth, targetHeight);

    const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    const pixels = imageData.data;
    const totalPixels = targetWidth * targetHeight;
    const grays = new Uint8ClampedArray(totalPixels);

    let luminanceSum = 0;
    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
      const gray = (77 * pixels[i] + 150 * pixels[i + 1] + 29 * pixels[i + 2]) >> 8;
      grays[p] = gray;
      luminanceSum += gray;
    }

    const isDarkThemeSlip = luminanceSum / totalPixels < 115;
    const histogram = new Uint32Array(256);

    for (let p = 0; p < totalPixels; p += 1) {
      const value = isDarkThemeSlip ? 255 - grays[p] : grays[p];
      grays[p] = value;
      histogram[value] += 1;
    }

    const threshold = Math.max(105, computeOtsuThreshold(histogram, totalPixels) - 8);

    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
      const value = grays[p];
      const output = value >= threshold ? 255 : (value * 115) >> 8;
      pixels[i] = output;
      pixels[i + 1] = output;
      pixels[i + 2] = output;
      pixels[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);
    return await canvasToPngBlob(canvas);
  } finally {
    drawable.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}

let warmWorker: Worker | null = null;
let warmWorkerPromise: Promise<Worker> | null = null;
let activeProgressCallback: ((progress: SlipOcrProgress) => void) | undefined;
let idleTimerId: number | null = null;
let pagehideHooked = false;

function scheduleIdleCleanup() {
  if (typeof window === "undefined") return;
  if (idleTimerId !== null) {
    window.clearTimeout(idleTimerId);
  }
  idleTimerId = window.setTimeout(() => {
    void terminateWarmOcrWorker();
  }, IDLE_TERMINATE_MS);
}

export async function terminateWarmOcrWorker(): Promise<void> {
  if (idleTimerId !== null && typeof window !== "undefined") {
    window.clearTimeout(idleTimerId);
    idleTimerId = null;
  }
  const pending = warmWorkerPromise;
  warmWorkerPromise = null;
  const current = warmWorker;
  warmWorker = null;

  if (current) {
    await current.terminate().catch(() => {});
  } else if (pending) {
    const resolved = await pending.catch(() => null);
    if (resolved) {
      await resolved.terminate().catch(() => {});
    }
  }
}

function ensurePagehideCleanup() {
  if (pagehideHooked || typeof window === "undefined") return;
  pagehideHooked = true;
  window.addEventListener("pagehide", () => {
    void terminateWarmOcrWorker();
  });
}

async function createConfiguredWorker(withLogger: boolean): Promise<Worker> {
  const worker = await createWorker(OCR_LANG, OEM.LSTM_ONLY, {
    langPath: FAST_LANG_PATH,
    ...(withLogger
      ? {
          logger: (msg: LoggerMessage) => {
            if (activeProgressCallback) {
              activeProgressCallback(mapLoggerToProgress(msg));
            }
          },
        }
      : {}),
  });
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    user_defined_dpi: "150",
  });
  return worker;
}

async function getWarmWorker(): Promise<Worker> {
  ensurePagehideCleanup();

  if (idleTimerId !== null && typeof window !== "undefined") {
    window.clearTimeout(idleTimerId);
    idleTimerId = null;
  }

  if (warmWorker) {
    return warmWorker;
  }

  if (warmWorkerPromise) {
    return warmWorkerPromise;
  }

  warmWorkerPromise = (async () => {
    const worker = await createConfiguredWorker(true);
    warmWorker = worker;
    warmWorkerPromise = null;
    return worker;
  })();

  try {
    return await warmWorkerPromise;
  } catch (err) {
    warmWorkerPromise = null;
    throw err;
  }
}

export function getRecommendedOcrConcurrency(batchSize: number): number {
  if (batchSize <= 1) return 1;
  const cores =
    typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
      ? navigator.hardwareConcurrency
      : 4;
  const isCompactMobile = typeof window !== "undefined" && window.innerWidth < 768;
  const maxAllowed = isCompactMobile ? 2 : 3;
  return Math.min(batchSize, maxAllowed, Math.max(2, Math.floor(cores / 2)));
}

export interface ParallelOcrPool {
  concurrency: number;
  readSlip: (
    file: Blob,
    workerSlot: number,
    onProgress?: (progress: SlipOcrProgress) => void
  ) => Promise<ParsedSlipData>;
  releaseBurstWorkers: () => Promise<void>;
}

/**
 * Reuses the warm primary worker as slot 0 and spawns burst workers ONLY for multi-slip batches.
 * Extra burst workers are terminated immediately in releaseBurstWorkers() to keep mobile RAM lean.
 */
export async function openParallelOcrPool(batchSize: number): Promise<ParallelOcrPool> {
  const concurrency = getRecommendedOcrConcurrency(batchSize);
  const primary = await getWarmWorker();
  const burstWorkers: Worker[] = [];

  if (concurrency > 1) {
    const extraCount = concurrency - 1;
    const spawned = await Promise.all(
      Array.from({ length: extraCount }, () => createConfiguredWorker(false).catch(() => null))
    );
    for (const w of spawned) {
      if (w) burstWorkers.push(w);
    }
  }

  const workers: Worker[] = [primary, ...burstWorkers];

  return {
    concurrency: workers.length,
    async readSlip(file, workerSlot, onProgress) {
      const startedAt = performance.now();
      const worker = workers[workerSlot % workers.length];
      if (workerSlot === 0) activeProgressCallback = onProgress;
      try {
        onProgress?.({ percent: 10, stage: "กำลังปรับภาพในเครื่อง..." });
        const processedBlob = await preprocessSlipImage(file);
        onProgress?.({ percent: 55, stage: "กำลังอ่านยอดเงินจากสลิป..." });
        const result = await worker.recognize(
          processedBlob,
          {},
          { text: true, blocks: false, hocr: false, tsv: false }
        );
        const rawText = result.data.text ?? "";
        const fallbackDate = resolveFallbackDateFromFile(file);
        const parsed = await parseSlipText(rawText, fallbackDate);
        const durationMs = Math.round(performance.now() - startedAt);
        onProgress?.({ percent: 100, stage: `อ่านเสร็จใน ${(durationMs / 1000).toFixed(1)} วินาที` });

        return {
          ...parsed,
          dateDetected: parsed.dateDetected || (file instanceof File && Boolean(file.lastModified)),
          rawText,
          durationMs,
        };
      } finally {
        if (workerSlot === 0) activeProgressCallback = undefined;
      }
    },
    async releaseBurstWorkers() {
      await Promise.all(burstWorkers.map((w) => w.terminate().catch(() => {})));
      scheduleIdleCleanup();
    },
  };
}

export function prewarmSlipOcr(): void {
  if (typeof window === "undefined") return;
  void getWarmWorker()
    .then(() => {
      scheduleIdleCleanup();
    })
    .catch(() => {
      // Silent prewarm ignore; real OCR call surfaces errors
    });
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

export interface SlipOcrSession {
  readSlip: (file: Blob, onProgress?: (progress: SlipOcrProgress) => void) => Promise<ParsedSlipData>;
  terminate: () => Promise<void>;
}

export function createSlipOcrSession(): SlipOcrSession {
  return {
    async readSlip(file, onProgress) {
      const startedAt = performance.now();
      activeProgressCallback = onProgress;
      try {
        onProgress?.({ percent: 8, stage: "กำลังปรับภาพในเครื่อง..." });
        const processedBlob = await preprocessSlipImage(file);

        const worker = await getWarmWorker();
        onProgress?.({ percent: 55, stage: "กำลังอ่านยอดเงินจากสลิป..." });
        const result = await worker.recognize(
          processedBlob,
          {},
          { text: true, blocks: false, hocr: false, tsv: false }
        );
        const rawText = result.data.text ?? "";

        onProgress?.({ percent: 98, stage: "กำลังดึงยอดเงินและวันที่..." });
        const fallbackDate = resolveFallbackDateFromFile(file);
        const parsed = await parseSlipText(rawText, fallbackDate);
        const durationMs = Math.round(performance.now() - startedAt);

        onProgress?.({ percent: 100, stage: `อ่านเสร็จใน ${(durationMs / 1000).toFixed(1)} วินาที` });
        scheduleIdleCleanup();

        return {
          ...parsed,
          dateDetected: parsed.dateDetected || (file instanceof File && Boolean(file.lastModified)),
          rawText,
          durationMs,
        };
      } finally {
        activeProgressCallback = undefined;
      }
    },
    async terminate() {
      scheduleIdleCleanup();
    },
  };
}

export async function readSlipLocally(
  file: Blob,
  onProgress?: (progress: SlipOcrProgress) => void
): Promise<ParsedSlipData> {
  const session = createSlipOcrSession();
  return session.readSlip(file, onProgress);
}
