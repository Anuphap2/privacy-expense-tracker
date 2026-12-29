import { describe, expect, it } from "vitest";
import {
  diffNewEntryPaths,
  getStartOfTodayBangkokMs,
  inferImageMimeType,
  isSupportedSlipImage,
  listImageEntriesFast,
  pickSlipsFromDirectoryByMode,
  scanFolderForNewImages,
  type ExtendedDirectoryHandle,
  type WatchedFolderRecord,
} from "./folderWatcher";

describe("folderWatcher large-folder (3,000+ images) optimization", () => {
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

  it("diffs 3,500 image paths in RAM and calls getFile() ONLY for newly added files", async () => {
    let getFileCalls = 0;
    const totalOld = 3500;
    const existingPaths: string[] = [];

    for (let i = 0; i < totalOld; i += 1) {
      existingPaths.push(`KTB_${String(i).padStart(4, "0")}.jpg`);
    }

    const dirHandle = {
      kind: "directory" as const,
      name: "Krungthai NEXT",
      async *values() {
        for (const name of existingPaths) {
          yield {
            kind: "file" as const,
            name,
            async getFile() {
              getFileCalls += 1;
              return new File(["old"], name, { type: "", lastModified: 1000 });
            },
          };
        }
        yield {
          kind: "file" as const,
          name: "KTB_NEW_3501.jpg",
          async getFile() {
            getFileCalls += 1;
            return new File(["new-slip-bytes"], "KTB_NEW_3501.jpg", {
              type: "",
              lastModified: Date.now(),
            });
          },
        };
      },
    } as unknown as ExtendedDirectoryHandle;

    const record: WatchedFolderRecord = {
      id: "folder-1",
      label: "Krungthai NEXT",
      folderName: "Krungthai NEXT",
      handle: dirHandle,
      autoWatch: true,
      autoOcr: true,
      seenPaths: existingPaths,
      lastScanAt: null,
      lastKnownCount: totalOld,
      createdAt: new Date().toISOString(),
    };

    const result = await scanFolderForNewImages(record);

    expect(result.updatedRecord.lastKnownCount).toBe(3501);
    expect(result.newFiles).toHaveLength(1);
    expect(result.newFiles[0].name).toBe("KTB_NEW_3501.jpg");
    expect(result.newFiles[0].type).toBe("image/jpeg");
    // Crucial: getFile() was called ONCE, NOT 3,501 times!
    expect(getFileCalls).toBe(1);
  });

  it("picks only today's slips (Bangkok time) or latest 5 from nested subfolders", async () => {
    const startOfToday = getStartOfTodayBangkokMs();
    const yesterday = startOfToday - 3600_000;
    const todayEarly = startOfToday + 60_000;
    const todayLate = startOfToday + 120_000;

    const makeFileHandle = (name: string, lastModified: number) => ({
      kind: "file" as const,
      name,
      async getFile() {
        return new File(["bytes"], name, { type: "", lastModified });
      },
    });

    const subDir = {
      kind: "directory" as const,
      name: "2026-12",
      async *values() {
        yield makeFileHandle("today_nested.jpg", todayLate);
        yield makeFileHandle("old_nested.jpg", yesterday);
      },
    };

    const rootDir = {
      kind: "directory" as const,
      name: "Krungthai NEXT",
      async *values() {
        yield makeFileHandle("today_root.png", todayEarly);
        yield subDir;
      },
    } as unknown as ExtendedDirectoryHandle;

    const fastEntries = await listImageEntriesFast(rootDir);
    expect(fastEntries).toHaveLength(3);

    const todayResult = await pickSlipsFromDirectoryByMode(rootDir, "today");
    expect(todayResult.totalImages).toBe(3);
    expect(todayResult.files.map((f) => f.name)).toEqual(["today_nested.jpg", "today_root.png"]);

    const latest1 = await pickSlipsFromDirectoryByMode(rootDir, "latest1");
    expect(latest1.files.map((f) => f.name)).toEqual(["today_nested.jpg"]);

    const diff = diffNewEntryPaths(fastEntries, new Set(["today_root.png"]));
    expect(diff.newEntries.map((e) => e.relativePath)).toEqual([
      "2026-12/today_nested.jpg",
      "2026-12/old_nested.jpg",
    ]);
  });
});
