import { createWorker, OEM, PSM, type LoggerMessage, type Worker } from "tesseract.js";
import type { OcrSpeedMode, ParsedSlipData } from "../types";
import { parseSlipText } from "./slipParser";

export interface SlipOcrProgress {
  percent: number;
  stage: string;
}

const FAST_LANG_PATH = "https://tessdata.projectnaptha.com/4.0.0_fast";
const MAX_IMAGE_WIDTH = 700;
const MAX_IMAGE_HEIGHT = 1500;
const IDLE_TERMINATE_MS = 3 * 60 * 1000; // Free WASM RAM after 3 minutes idle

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
      return { percent: Math.round(60 + p * 38), stage: "กำลังอ่านข้อความจากสลิป..." };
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

    // Invert dark-mode bank slips so text is dark on white
    const isDarkThemeSlip = luminanceSum / totalPixels < 115;
    const histogram = new Uint32Array(256);

    for (let p = 0; p < totalPixels; p += 1) {
      const value = isDarkThemeSlip ? 255 - grays[p] : grays[p];
      grays[p] = value;
      histogram[value] += 1;
    }

    // Strip soft bank slip watermarks via Otsu threshold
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

// Warm singleton worker manager: avoids 3-6s cold-start on every slip while freeing RAM when idle
let warmWorker: Worker | null = null;
let warmWorkerLang: OcrSpeedMode | null = null;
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
  warmWorkerLang = null;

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

async function getWarmWorker(mode: OcrSpeedMode): Promise<Worker> {
  ensurePagehideCleanup();

  if (idleTimerId !== null && typeof window !== "undefined") {
    window.clearTimeout(idleTimerId);
    idleTimerId = null;
  }

  if (warmWorker && warmWorkerLang === mode) {
    return warmWorker;
  }

  if (warmWorkerPromise && warmWorkerLang === mode) {
    return warmWorkerPromise;
  }

  // Switching language mode: cleanly terminate previous worker first
  if (warmWorker || warmWorkerPromise) {
    await terminateWarmOcrWorker();
  }

  warmWorkerLang = mode;
  warmWorkerPromise = (async () => {
    const worker = await createWorker(mode, OEM.LSTM_ONLY, {
      langPath: FAST_LANG_PATH,
      logger: (msg) => {
        if (activeProgressCallback) {
          activeProgressCallback(mapLoggerToProgress(msg));
        }
      },
    });
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      user_defined_dpi: "150",
    });
    warmWorker = worker;
    warmWorkerPromise = null;
    return worker;
  })();

  try {
    return await warmWorkerPromise;
  } catch (err) {
    warmWorkerPromise = null;
    warmWorkerLang = null;
    throw err;
  }
}

export function prewarmSlipOcr(mode: OcrSpeedMode = "tha+eng"): void {
  if (typeof window === "undefined") return;
  void getWarmWorker(mode)
    .then(() => {
      scheduleIdleCleanup();
    })
    .catch(() => {
      // Ignore silent prewarm failures; real OCR call will surface any error
    });
}

export interface SlipOcrSession {
  readSlip: (file: Blob, onProgress?: (progress: SlipOcrProgress) => void) => Promise<ParsedSlipData>;
  terminate: () => Promise<void>;
}

export function createSlipOcrSession(mode: OcrSpeedMode = "tha+eng"): SlipOcrSession {
  return {
    async readSlip(file, onProgress) {
      const startedAt = performance.now();
      activeProgressCallback = onProgress;
      try {
        onProgress?.({ percent: 6, stage: "กำลังปรับภาพและตัดลายน้ำในเครื่อง..." });
        const processedBlob = await preprocessSlipImage(file);

        const worker = await getWarmWorker(mode);
        onProgress?.({ percent: 55, stage: "กำลังอ่านข้อความจากสลิป..." });
        const result = await worker.recognize(
          processedBlob,
          {},
          { text: true, blocks: false, hocr: false, tsv: false }
        );
        const rawText = result.data.text ?? "";

        onProgress?.({ percent: 98, stage: "กำลังดึงยอดเงินและวันที่..." });
        const parsed = await parseSlipText(rawText);
        const durationMs = Math.round(performance.now() - startedAt);

        onProgress?.({ percent: 100, stage: `อ่านเสร็จใน ${(durationMs / 1000).toFixed(1)} วินาที` });
        scheduleIdleCleanup();

        return {
          ...parsed,
          rawText,
          durationMs,
          ocrMode: mode,
        };
      } finally {
        activeProgressCallback = undefined;
      }
    },
    async terminate() {
      // Keep worker warm for subsequent slips; idle timer reclaims RAM after 3 minutes
      scheduleIdleCleanup();
    },
  };
}

export async function readSlipLocally(
  file: Blob,
  onProgress?: (progress: SlipOcrProgress) => void,
  mode: OcrSpeedMode = "tha+eng"
): Promise<ParsedSlipData> {
  const session = createSlipOcrSession(mode);
  return session.readSlip(file, onProgress);
}
