import { describe, expect, it } from "vitest";
import {
  buildFileFingerprint,
  diffNewSlipFiles,
  isSupportedSlipImage,
} from "./folderWatcher";

describe("folderWatcher slip image filtering and diffing", () => {
  it("accepts standard image extensions and rejects hidden or partial temp files", () => {
    expect(isSupportedSlipImage({ name: "KTB_20261230_1430.jpg" })).toBe(true);
    expect(isSupportedSlipImage({ name: "slip.PNG" })).toBe(true);
    expect(isSupportedSlipImage({ name: "receipt.webp" })).toBe(true);
    expect(isSupportedSlipImage({ name: ".pending-123.jpg" })).toBe(false);
    expect(isSupportedSlipImage({ name: "Thumbs.db" })).toBe(false);
    expect(isSupportedSlipImage({ name: "download.crdownload" })).toBe(false);
    expect(isSupportedSlipImage({ name: "notes.txt" })).toBe(false);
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

    // Re-running with updated seen keys finds zero new files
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
});
