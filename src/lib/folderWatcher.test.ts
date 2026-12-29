import { describe, expect, it } from "vitest";
import {
  extractTimestampFromFilename,
  getStartOfMonthBangkokMs,
  getStartOfTodayBangkokMs,
  inferImageMimeType,
  isSupportedSlipImage,
  pickSlipsFromDirectoryByMode,
  scanFolderForNewImages,
  selectFromFallbackDirectory,
  type ExtendedDirectoryHandle,
  type WatchedFolderRecord,
} from "./folderWatcher";

describe("folderWatcher zero-IO filename filtering for 3,000+ images", () => {
  it("parses Thai bank slip filename timestamps (Unix ms, YYYYMMDD_HHMMSS, BE year, DD-MM-YYYY)", () => {
    expect(extractTimestampFromFilename("1767080400123.jpg")).toBe(1767080400123);
    expect(extractTimestampFromFilename("KrungthaiNEXT_20261230_143025.jpg")).toBe(
      Date.UTC(2026, 11, 30, 7, 30, 25)
    );
    expect(extractTimestampFromFilename("KTB_25691230_090000.png")).toBe(
      Date.UTC(2026, 11, 30, 2, 0, 0)
    );
    expect(extractTimestampFromFilename("slip-30-12-2026.webp")).toBe(
      Date.UTC(2026, 11, 30, 5, 0, 0)
    );
    expect(extractTimestampFromFilename("random_photo.jpg")).toBeNull();

    expect(isSupportedSlipImage({ name: "KTB_20261230_1430.jpg", type: "" })).toBe(true);
    expect(isSupportedSlipImage({ name: ".pending-123.jpg", type: "image/jpeg" })).toBe(false);
    expect(inferImageMimeType("KTB_slip.JPG", "")).toBe("image/jpeg");
  });

  it("picks today's slips and latest 5 from 3,500 Krungthai-style files with <= 20 getFile() calls", async () => {
    const startOfToday = getStartOfTodayBangkokMs();
    const todayTs1 = startOfToday + 60_000;
    const todayTs2 = startOfToday + 180_000;
    let getFileCalls = 0;

    const dirHandle = {
      kind: "directory" as const,
      name: "Krungthai NEXT",
      async *values() {
        // 3,498 old files with Unix ms filenames from months ago
        const oldBase = startOfToday - 90 * 24 * 60 * 60 * 1000;
        for (let i = 0; i < 3498; i += 1) {
          const ts = oldBase + i * 60_000;
          const name = `${ts}.jpg`;
          yield {
            kind: "file" as const,
            name,
            async getFile() {
              getFileCalls += 1;
              return new File(["old"], name, { type: "", lastModified: ts });
            },
          };
        }
        // 2 files from today
        for (const ts of [todayTs1, todayTs2]) {
          const name = `${ts}.jpg`;
          yield {
            kind: "file" as const,
            name,
            async getFile() {
              getFileCalls += 1;
              return new File(["today-slip"], name, { type: "", lastModified: ts });
            },
          };
        }
      },
    } as unknown as ExtendedDirectoryHandle;

    const todayResult = await pickSlipsFromDirectoryByMode(dirHandle, "today");
    expect(todayResult.totalImages).toBe(3500);
    expect(todayResult.files.map((f) => f.name)).toEqual([`${todayTs2}.jpg`, `${todayTs1}.jpg`]);
    // Only statted the 2 today candidates, NOT 3,500!
    expect(getFileCalls).toBeLessThanOrEqual(5);

    getFileCalls = 0;
    const latest5 = await pickSlipsFromDirectoryByMode(dirHandle, "latest5");
    expect(latest5.files).toHaveLength(5);
    expect(latest5.files[0].name).toBe(`${todayTs2}.jpg`);
    // Only statted top 20 candidates, NOT 3,500!
    expect(getFileCalls).toBeLessThanOrEqual(20);
  });

  it("tail-samples non-dated 3,500-file folders in <= 80 getFile() calls instead of 3,500", async () => {
    let getFileCalls = 0;
    const dirHandle = {
      kind: "directory" as const,
      name: "RandomSlips",
      async *values() {
        for (let i = 1; i <= 3500; i += 1) {
          const name = `IMG_${String(i).padStart(4, "0")}.jpg`;
          yield {
            kind: "file" as const,
            name,
            async getFile() {
              getFileCalls += 1;
              return new File(["x"], name, { type: "", lastModified: 1_700_000_000_000 + i * 1000 });
            },
          };
        }
      },
    } as unknown as ExtendedDirectoryHandle;

    const latest5 = await pickSlipsFromDirectoryByMode(dirHandle, "latest5");
    expect(latest5.totalImages).toBe(3500);
    expect(latest5.files[0].name).toBe("IMG_3500.jpg");
    expect(getFileCalls).toBeLessThanOrEqual(80);
  });

  it("incremental watcher diff calls getFile() ONLY ONCE when 1 new file arrives among 3,500", async () => {
    let getFileCalls = 0;
    const existingPaths = Array.from({ length: 3500 }, (_, i) => `KTB_${i}.jpg`);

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
          name: "KTB_NEW.jpg",
          async getFile() {
            getFileCalls += 1;
            return new File(["new"], "KTB_NEW.jpg", { type: "", lastModified: Date.now() });
          },
        };
      },
    } as unknown as ExtendedDirectoryHandle;

    const record: WatchedFolderRecord = {
      id: "f1",
      label: "Krungthai NEXT",
      folderName: "Krungthai NEXT",
      handle: dirHandle,
      autoWatch: true,
      autoOcr: true,
      seenPaths: existingPaths,
      lastScanAt: null,
      lastKnownCount: 3500,
      createdAt: new Date().toISOString(),
    };

    const res = await scanFolderForNewImages(record);
    expect(res.newFiles).toHaveLength(1);
    expect(res.newFiles[0].name).toBe("KTB_NEW.jpg");
    expect(getFileCalls).toBe(1);
  });

  it("picks slips starting from a chosen month (sinceMonth) across 3,500 files with zero getFile() on older months", async () => {
    const decStartMs = getStartOfMonthBangkokMs("2026-12");
    expect(decStartMs).toBe(Date.UTC(2026, 10, 30, 17, 0, 0)); // 2026-12-01T00:00:00+07:00

    let getFileCalls = 0;
    const novStartMs = getStartOfMonthBangkokMs("2026-11");
    const decSlip1 = decStartMs + 2 * 60 * 60 * 1000;
    const decSlip2 = decStartMs + 5 * 24 * 60 * 60 * 1000;
    const novSlip = novStartMs + 10 * 24 * 60 * 60 * 1000;

    const dirHandle = {
      kind: "directory" as const,
      name: "Krungthai NEXT",
      async *values() {
        // 3,497 old files from Jan-Oct 2026
        const jan2026 = Date.UTC(2026, 0, 1, 5, 0, 0);
        for (let i = 0; i < 3497; i += 1) {
          const ts = jan2026 + i * 60 * 60 * 1000;
          const name = `${ts}.jpg`;
          yield {
            kind: "file" as const,
            name,
            async getFile() {
              getFileCalls += 1;
              return new File(["old"], name, { type: "", lastModified: ts });
            },
          };
        }
        // 1 file in Nov 2026, 2 files in Dec 2026
        for (const ts of [novSlip, decSlip1, decSlip2]) {
          const name = `${ts}.jpg`;
          yield {
            kind: "file" as const,
            name,
            async getFile() {
              getFileCalls += 1;
              return new File(["slip"], name, { type: "", lastModified: ts });
            },
          };
        }
      },
    } as unknown as ExtendedDirectoryHandle;

    // Pick since Dec 2026 -> only 2 Dec files returned, <= 5 getFile() calls out of 3,500!
    const decRes = await pickSlipsFromDirectoryByMode(dirHandle, "sinceMonth", undefined, {
      sinceMonth: "2026-12",
    });
    expect(decRes.totalImages).toBe(3500);
    expect(decRes.files.map((f) => f.name)).toEqual([`${decSlip2}.jpg`, `${decSlip1}.jpg`]);
    expect(getFileCalls).toBeLessThanOrEqual(5);

    // Pick since Nov 2026 -> 3 files (Dec2, Dec1, Nov), <= 5 getFile() calls out of 3,500!
    getFileCalls = 0;
    const novRes = await pickSlipsFromDirectoryByMode(dirHandle, "sinceMonth", undefined, {
      sinceMonth: "2026-11",
    });
    expect(novRes.files.map((f) => f.name)).toEqual([
      `${decSlip2}.jpg`,
      `${decSlip1}.jpg`,
      `${novSlip}.jpg`,
    ]);
    expect(getFileCalls).toBeLessThanOrEqual(5);
  });

  it("filters fallback directory files cleanly by sinceMonth", () => {
    const octFile = new File(["a"], "oct.jpg", {
      type: "image/jpeg",
      lastModified: Date.UTC(2026, 9, 15, 5, 0, 0),
    });
    const novFile = new File(["b"], "nov.jpg", {
      type: "image/jpeg",
      lastModified: Date.UTC(2026, 10, 10, 5, 0, 0),
    });
    const decFile = new File(["c"], "dec.jpg", {
      type: "image/jpeg",
      lastModified: Date.UTC(2026, 11, 2, 5, 0, 0),
    });

    const result = selectFromFallbackDirectory([octFile, novFile, decFile], "ktb-test", "sinceMonth", {
      sinceMonth: "2026-11",
    });
    expect(result.totalImages).toBe(3);
    expect(result.selectedFiles.map((f) => f.name)).toEqual(["dec.jpg", "nov.jpg"]);
  });
});
