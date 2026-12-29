import { describe, expect, it } from "vitest";
import {
  buildFileFingerprint,
  diffNewSlipFiles,
  inferImageMimeType,
  isSupportedSlipImage,
  listImagesInDirectory,
  type ExtendedDirectoryHandle,
} from "./folderWatcher";

describe("folderWatcher slip image filtering, recursion, and diffing", () => {
  it("accepts standard image extensions even when MIME type is empty, rejects hidden/temp files", () => {
    expect(isSupportedSlipImage({ name: "KTB_20261230_1430.jpg", type: "" })).toBe(true);
    expect(isSupportedSlipImage({ name: "slip.PNG", type: "" })).toBe(true);
    expect(isSupportedSlipImage({ name: "receipt.webp", type: "" })).toBe(true);
    expect(isSupportedSlipImage({ name: "android_media_123", type: "image/jpeg" })).toBe(true);
    expect(isSupportedSlipImage({ name: ".pending-123.jpg", type: "image/jpeg" })).toBe(false);
    expect(isSupportedSlipImage({ name: "Thumbs.db", type: "" })).toBe(false);
    expect(isSupportedSlipImage({ name: "download.crdownload", type: "" })).toBe(false);
    expect(isSupportedSlipImage({ name: "notes.txt", type: "text/plain" })).toBe(false);
    expect(inferImageMimeType("KTB_slip.JPG", "")).toBe("image/jpeg");
    expect(inferImageMimeType("KTB_slip.png", "")).toBe("image/png");
  });

  it("detects only newly added or modified slip images in chronological order", () => {
    const oldSlip = { name: "ktb_01.jpg", size: 120_000, lastModified: 1000 };
    const newSlipLate = { name: "ktb_03.jpg", size: 135_000, lastModified: 3000 };
    const newSlipEarly = { name: "ktb_02.png", size: 98_000, lastModified: 2000 };
    const nonImage = { name: "readme.txt", size: 50, lastModified: 4000 };

    const seen = [buildFileFingerprint(oldSlip)];
    const result = diffNewSlipFiles([oldSlip, newSlipLate, nonImage, newSlipEarly], seen);

    expect(result.totalImages).toBe(3);
    expect(result.newFiles.map((f) => f.name)).toEqual(["ktb_02.png", "ktb_03.jpg"]);
    expect(result.nextSeenKeys).toHaveLength(3);

    const secondScan = diffNewSlipFiles(
      [oldSlip, newSlipLate, nonImage, newSlipEarly],
      result.nextSeenKeys
    );
    expect(secondScan.newFiles).toHaveLength(0);
    expect(secondScan.totalImages).toBe(3);
  });

  it("treats a replaced file with changed size or timestamp as new", () => {
    const original = { name: "latest.jpg", size: 50_000, lastModified: 1000 };
    const overwritten = { name: "latest.jpg", size: 54_200, lastModified: 2000 };

    const first = diffNewSlipFiles([original], []);
    const second = diffNewSlipFiles([overwritten], first.nextSeenKeys);

    expect(second.newFiles).toHaveLength(1);
    expect(second.newFiles[0].size).toBe(54_200);
  });

  it("recursively scans nested subfolders and normalizes empty MIME types", async () => {
    const makeFileHandle = (name: string, content: string, type = "") => ({
      kind: "file" as const,
      name,
      async getFile() {
        return new File([content], name, { type, lastModified: 1700000000000 });
      },
    });

    const subDir = {
      kind: "directory" as const,
      name: "2026-12",
      async *values() {
        yield makeFileHandle("ktb_nested.jpg", "fake-jpg-bytes", "");
        yield makeFileHandle("ignore.txt", "text", "text/plain");
      },
    };

    const hiddenDir = {
      kind: "directory" as const,
      name: ".thumbnails",
      async *values() {
        yield makeFileHandle("thumb.jpg", "thumb", "image/jpeg");
      },
    };

    const rootDir = {
      kind: "directory" as const,
      name: "Krungthai NEXT",
      async *values() {
        yield makeFileHandle("ktb_root.PNG", "fake-png-bytes", "");
        yield subDir;
        yield hiddenDir;
      },
    } as unknown as ExtendedDirectoryHandle;

    const scanned = await listImagesInDirectory(rootDir);
    expect(scanned.map((item) => item.relativePath)).toEqual([
      "ktb_root.PNG",
      "2026-12/ktb_nested.jpg",
    ]);
    expect(scanned[0].type).toBe("image/png");
    expect(scanned[1].type).toBe("image/jpeg");
  });
});
