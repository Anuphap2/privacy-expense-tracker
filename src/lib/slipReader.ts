import { createWorker, type LoggerMessage, type Worker } from "tesseract.js";
import type { ParsedSlipData } from "../types";
import { parseSlipText } from "./slipParser";

export interface SlipOcrProgress {
  percent: number;
  stage: string;
}

const MAX_IMAGE_WIDTH = 1000;

function mapLoggerToProgress(msg: LoggerMessage): SlipOcrProgress {
  const p = typeof msg.progress === "number" ? Math.max(0, Math.min(1, msg.progress)) : 0;
  switch (msg.status) {
    case "loading tesseract core":
      return { percent: Math.round(5 + p * 15), stage: "กำลังโหลดเอนจิน OCR..." };
    case "initializing tesseract":
      return { percent: Math.round(20 + p * 10), stage: "กำลังเตรียมเอนจิน OCR..." };
    case "loading language traineddata":
      return { percent: Math.round(30 + p * 20), stage: "กำลังโหลดชุดภาษาไทย-อังกฤษ..." };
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
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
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

export async function preprocessSlipImage(file: Blob): Promise<string> {
  const drawable = await decodeImageToDrawable(file);
  const canvas = document.createElement("canvas");

  try {
    const scale = drawable.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / drawable.width : 1;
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
      const gray = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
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

    // Remove faint bank watermarks via Otsu threshold with slight high-key bias
    const threshold = Math.max(105, computeOtsuThreshold(histogram, totalPixels) - 8);

    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
      const value = grays[p];
      // Soft-binarize: push background/watermarks to crisp white, deepen text strokes
      const output = value >= threshold ? 255 : Math.max(0, Math.round(value * 0.45));
      pixels[i] = output;
      pixels[i + 1] = output;
      pixels[i + 2] = output;
      pixels[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL("image/png");
  } finally {
    drawable.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export interface SlipOcrSession {
  readSlip: (file: Blob, onProgress?: (progress: SlipOcrProgress) => void) => Promise<ParsedSlipData>;
  terminate: () => Promise<void>;
}

export function createSlipOcrSession(): SlipOcrSession {
  let worker: Worker | null = null;
  let activeProgressCallback: ((progress: SlipOcrProgress) => void) | undefined;

  async function ensureWorker(): Promise<Worker> {
    if (worker) {
      return worker;
    }
    worker = await createWorker("tha+eng", undefined, {
      logger: (msg) => {
        if (activeProgressCallback) {
          activeProgressCallback(mapLoggerToProgress(msg));
        }
      },
    });
    return worker;
  }

  return {
    async readSlip(file, onProgress) {
      activeProgressCallback = onProgress;
      try {
        onProgress?.({ percent: 4, stage: "กำลังปรับภาพและตัดลายน้ำในเครื่อง..." });
        const processedDataUrl = await preprocessSlipImage(file);

        const activeWorker = await ensureWorker();
        const result = await activeWorker.recognize(processedDataUrl);
        const rawText = result.data.text ?? "";

        onProgress?.({ percent: 98, stage: "กำลังดึงยอดเงินและวันที่..." });
        const parsed = await parseSlipText(rawText);

        onProgress?.({ percent: 100, stage: "อ่านสลิปเรียบร้อย" });
        return {
          ...parsed,
          rawText,
        };
      } finally {
        activeProgressCallback = undefined;
      }
    },
    async terminate() {
      if (worker) {
        const toTerminate = worker;
        worker = null;
        await toTerminate.terminate();
      }
    },
  };
}

export async function readSlipLocally(
  file: Blob,
  onProgress?: (progress: SlipOcrProgress) => void
): Promise<ParsedSlipData> {
  const session = createSlipOcrSession();
  try {
    return await session.readSlip(file, onProgress);
  } finally {
    await session.terminate();
  }
}
