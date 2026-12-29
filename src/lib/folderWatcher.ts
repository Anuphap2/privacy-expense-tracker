const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|bmp|gif|heic|heif)$/i;
const IGNORED_TEMP_REGEX = /(^\.|^thumbs\.db$|\.(tmp|part|crdownload|download)$)/i;

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  bmp: "image/bmp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

const DB_NAME = "slipledger-folders-v1";
const DB_VERSION = 1;
const STORE_NAME = "folders";
const FALLBACK_SEEN_STORAGE_KEY = "slipledger-fallback-folder-watermark-v2";
const MAX_SEEN_PATHS = 50_000;
const MAX_SCAN_DEPTH = 4;
const PARALLEL_STAT_BATCH_SIZE = 64;
export const MAX_BATCH_OCR_FILES = 20;

export type FolderPermissionState = "granted" | "prompt" | "denied";
export type FolderImportMode = "newOnly" | "today" | "latest5";

export interface ExtendedDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: "read" | "readwrite" }) => Promise<FolderPermissionState>;
  requestPermission?: (descriptor?: { mode?: "read" | "readwrite" }) => Promise<FolderPermissionState>;
  values: () => AsyncIterableIterator<FileSystemHandle>;
}

export interface FileSystemObserverRecord {
  type: string;
  relativePathComponents?: string[];
}

export interface FileSystemObserverLike {
  observe: (handle: FileSystemDirectoryHandle, options?: { recursive?: boolean }) => Promise<void>;
  disconnect: () => void;
}

interface WindowWithFsApi extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: "read" | "readwrite";
    startIn?: "desktop" | "documents" | "downloads" | "music" | "pictures" | "videos";
  }) => Promise<ExtendedDirectoryHandle>;
  FileSystemObserver?: new (
    callback: (records: FileSystemObserverRecord[]) => void
  ) => FileSystemObserverLike;
}

export interface WatchedFolderRecord {
  id: string;
  label: string;
  folderName: string;
  handle: ExtendedDirectoryHandle;
  autoWatch: boolean;
  autoOcr: boolean;
  /** Compact relative paths of known images (fast name-only diff for 3,000+ files) */
  seenPaths?: string[];
  /** Legacy field kept optional for seamless IndexedDB migration */
  seenKeys?: string[];
  lastScanAt: string | null;
  lastKnownCount: number;
  createdAt: string;
}

export interface FileMetaLike {
  name: string;
  size: number;
  lastModified: number;
  type?: string;
  relativePath?: string;
}

export interface DirectoryEntryRef {
  handle: FileSystemFileHandle;
  name: string;
  relativePath: string;
}

export interface FolderScanProgress {
  phase: "listing" | "checking_dates";
  processed: number;
  total: number;
}

export function inferImageMimeType(fileName: string, currentType?: string): string {
  if (currentType && currentType.startsWith("image/")) {
    return currentType;
  }
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  if (match && EXT_TO_MIME[match[1]]) {
    return EXT_TO_MIME[match[1]];
  }
  return currentType || "";
}

export function isSupportedSlipImage(file: Pick<FileMetaLike, "name" | "type">): boolean {
  const trimmed = file.name.trim();
  if (!trimmed || IGNORED_TEMP_REGEX.test(trimmed)) {
    return false;
  }
  if (file.type && file.type.startsWith("image/")) {
    return true;
  }
  return IMAGE_EXT_REGEX.test(trimmed);
}

export function normalizeImageFile(file: File): File {
  const inferred = inferImageMimeType(file.name, file.type);
  if (inferred && inferred !== file.type) {
    return new File([file], file.name, {
      type: inferred,
      lastModified: file.lastModified,
    });
  }
  return file;
}

export function getStartOfTodayBangkokMs(now: Date = new Date()): number {
  const bangkokOffsetMs = 7 * 60 * 60 * 1000;
  const bangkokNow = new Date(now.getTime() + bangkokOffsetMs);
  const midnightBangkokUtc = Date.UTC(
    bangkokNow.getUTCFullYear(),
    bangkokNow.getUTCMonth(),
    bangkokNow.getUTCDate(),
    0,
    0,
    0,
    0
  );
  return midnightBangkokUtc - bangkokOffsetMs;
}

export function getKnownPathSet(record: Pick<WatchedFolderRecord, "seenPaths" | "seenKeys">): Set<string> {
  const paths = new Set<string>();
  if (record.seenPaths) {
    for (const p of record.seenPaths) {
      paths.add(p);
    }
  }
  if (record.seenKeys) {
    for (const key of record.seenKeys) {
      const pathOnly = key.split("::")[0];
      if (pathOnly) paths.add(pathOnly);
    }
  }
  return paths;
}

export function diffNewEntryPaths<T extends { relativePath: string }>(
  entries: T[],
  knownPaths: ReadonlySet<string>
): {
  newEntries: T[];
  nextSeenPaths: string[];
  totalImages: number;
} {
  const seen = new Set<string>(knownPaths);
  const newEntries: T[] = [];

  for (const entry of entries) {
    if (!seen.has(entry.relativePath)) {
      newEntries.push(entry);
      seen.add(entry.relativePath);
    }
  }

  const allPaths = Array.from(seen);
  const trimmed =
    allPaths.length > MAX_SEEN_PATHS
      ? allPaths.slice(allPaths.length - MAX_SEEN_PATHS)
      : allPaths;

  return {
    newEntries,
    nextSeenPaths: trimmed,
    totalImages: entries.length,
  };
}

export function supportsDirectoryPicker(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as WindowWithFsApi).showDirectoryPicker === "function";
}

export function supportsFileSystemObserver(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as WindowWithFsApi).FileSystemObserver === "function";
}

export function createFolderObserver(
  onChange: () => void
): FileSystemObserverLike | null {
  if (!supportsFileSystemObserver()) {
    return null;
  }
  const ObserverCtor = (window as WindowWithFsApi).FileSystemObserver;
  if (!ObserverCtor) return null;
  try {
    return new ObserverCtor(() => {
      onChange();
    });
  } catch {
    return null;
  }
}

export async function pickSlipFolder(): Promise<ExtendedDirectoryHandle> {
  const picker = (window as WindowWithFsApi).showDirectoryPicker;
  if (typeof picker !== "function") {
    throw new Error("เบราว์เซอร์นี้ยังไม่รองรับ File System Access API");
  }
  return picker({
    id: "slipledger-watch-folder",
    mode: "read",
    startIn: "pictures",
  });
}

export async function queryFolderPermission(
  handle: ExtendedDirectoryHandle
): Promise<FolderPermissionState> {
  if (typeof handle.queryPermission !== "function") {
    return "granted";
  }
  try {
    return await handle.queryPermission({ mode: "read" });
  } catch {
    return "prompt";
  }
}

export async function requestFolderPermission(
  handle: ExtendedDirectoryHandle
): Promise<boolean> {
  if (typeof handle.requestPermission !== "function") {
    return true;
  }
  try {
    const result = await handle.requestPermission({ mode: "read" });
    return result === "granted";
  } catch {
    return false;
  }
}

/**
 * Fast directory listing: walks filenames only WITHOUT calling getFile().
 * Handles 3,000+ images in tens of milliseconds.
 */
export async function listImageEntriesFast(
  handle: ExtendedDirectoryHandle,
  onProgress?: (progress: FolderScanProgress) => void,
  maxDepth = MAX_SCAN_DEPTH,
  prefix = "",
  accumulator: DirectoryEntryRef[] = []
): Promise<DirectoryEntryRef[]> {
  for await (const entry of handle.values()) {
    const entryName = entry.name;
    if (entryName.startsWith(".")) {
      continue;
    }

    const relPath = prefix ? `${prefix}/${entryName}` : entryName;

    if (entry.kind === "directory") {
      if (maxDepth > 0) {
        try {
          await listImageEntriesFast(
            entry as ExtendedDirectoryHandle,
            onProgress,
            maxDepth - 1,
            relPath,
            accumulator
          );
        } catch {
          // Skip unreadable subdirectories
        }
      }
      continue;
    }

    if (entry.kind !== "file") continue;
    if (!isSupportedSlipImage({ name: entryName })) continue;

    accumulator.push({
      handle: entry as FileSystemFileHandle,
      name: entryName,
      relativePath: relPath,
    });

    if (onProgress && accumulator.length % 250 === 0) {
      onProgress({
        phase: "listing",
        processed: accumulator.length,
        total: accumulator.length,
      });
    }
  }

  return accumulator;
}

/**
 * Reads File objects in parallel chunks so even 3,000+ files finish quickly without blocking UI.
 */
async function readFilesInParallelBatches(
  entries: DirectoryEntryRef[],
  onProgress?: (progress: FolderScanProgress) => void
): Promise<Array<{ entry: DirectoryEntryRef; file: File }>> {
  const results: Array<{ entry: DirectoryEntryRef; file: File }> = [];
  const total = entries.length;

  for (let i = 0; i < total; i += PARALLEL_STAT_BATCH_SIZE) {
    const slice = entries.slice(i, i + PARALLEL_STAT_BATCH_SIZE);
    const batch = await Promise.all(
      slice.map(async (entry) => {
        try {
          const file = await entry.handle.getFile();
          if (file.size > 0 && isSupportedSlipImage(file)) {
            return { entry, file };
          }
          return null;
        } catch {
          return null;
        }
      })
    );

    for (const item of batch) {
      if (item) results.push(item);
    }

    if (onProgress) {
      onProgress({
        phase: "checking_dates",
        processed: Math.min(total, i + slice.length),
        total,
      });
    }
  }

  return results;
}

/**
 * Ultra-fast incremental watcher scan:
 * - Walks filenames only (zero getFile() calls on existing 3,000+ files)
 * - Calls getFile() ONLY on newly arrived filenames!
 */
export async function scanFolderForNewImages(
  record: WatchedFolderRecord
): Promise<{
  newFiles: File[];
  updatedRecord: WatchedFolderRecord;
  truncatedCount: number;
}> {
  const entries = await listImageEntriesFast(record.handle);
  const knownPaths = getKnownPathSet(record);
  const { newEntries, nextSeenPaths, totalImages } = diffNewEntryPaths(entries, knownPaths);

  let newFiles: File[] = [];
  let truncatedCount = 0;

  if (newEntries.length > 0) {
    const loaded = await readFilesInParallelBatches(newEntries);
    loaded.sort((a, b) => a.file.lastModified - b.file.lastModified);

    if (loaded.length > MAX_BATCH_OCR_FILES) {
      truncatedCount = loaded.length - MAX_BATCH_OCR_FILES;
      // Pick the newest MAX_BATCH_OCR_FILES so recent slips are never buried
      const recent = loaded.slice(loaded.length - MAX_BATCH_OCR_FILES);
      newFiles = recent.map((item) => normalizeImageFile(item.file));
    } else {
      newFiles = loaded.map((item) => normalizeImageFile(item.file));
    }
  }

  const updatedRecord: WatchedFolderRecord = {
    ...record,
    seenPaths: nextSeenPaths,
    seenKeys: undefined,
    lastKnownCount: totalImages,
    lastScanAt: new Date().toISOString(),
  };

  return { newFiles, updatedRecord, truncatedCount };
}

/**
 * Selects either today's slips or latest N slips from a folder (fast parallel batch stat).
 */
export async function pickSlipsFromDirectoryByMode(
  handle: ExtendedDirectoryHandle,
  mode: "today" | "latest5" | "latest1",
  onProgress?: (progress: FolderScanProgress) => void
): Promise<{
  files: File[];
  allPaths: string[];
  totalImages: number;
  truncatedCount: number;
}> {
  const entries = await listImageEntriesFast(handle, onProgress);
  const allPaths = entries.map((e) => e.relativePath);

  if (entries.length === 0) {
    return { files: [], allPaths: [], totalImages: 0, truncatedCount: 0 };
  }

  const loaded = await readFilesInParallelBatches(entries, onProgress);

  let filtered = loaded;
  if (mode === "today") {
    const startOfToday = getStartOfTodayBangkokMs();
    filtered = loaded.filter((item) => item.file.lastModified >= startOfToday);
  }

  filtered.sort((a, b) => b.file.lastModified - a.file.lastModified);

  const limit = mode === "latest1" ? 1 : mode === "latest5" ? 5 : MAX_BATCH_OCR_FILES;
  const truncatedCount = Math.max(0, filtered.length - limit);
  const selected = filtered
    .slice(0, limit)
    .map((item) => normalizeImageFile(item.file));

  return {
    files: selected,
    allPaths,
    totalImages: entries.length,
    truncatedCount,
  };
}

function openFoldersDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("ไม่สามารถเปิด IndexedDB ได้"));
  });
}

export async function loadWatchedFolders(): Promise<WatchedFolderRecord[]> {
  try {
    const db = await openFoldersDb();
    return await new Promise<WatchedFolderRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as WatchedFolderRecord[]) ?? [];
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveWatchedFolder(record: WatchedFolderRecord): Promise<void> {
  const db = await openFoldersDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error("ไม่สามารถบันทึกการตั้งค่าโฟลเดอร์ได้"));
    };
  });
}

export async function removeWatchedFolder(id: string): Promise<void> {
  const db = await openFoldersDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error("ไม่สามารถลบโฟลเดอร์ได้"));
    };
  });
}

interface FallbackWatermarkEntry {
  maxLastModified: number;
  recentNames: string[];
}

/**
 * Compact O(N) fallback folder selector for 3,000+ files:
 * - Never calls normalizeImageFile() on all 3,000 files
 * - Stores only a tiny timestamp watermark in localStorage (safe from quota limits)
 */
export function selectFromFallbackDirectory(
  rawFiles: File[],
  folderKey: string,
  mode: FolderImportMode
): { selectedFiles: File[]; totalImages: number; truncatedCount: number } {
  const imageFiles = rawFiles.filter((file) => file.size > 0 && isSupportedSlipImage(file));
  const totalImages = imageFiles.length;

  let map: Record<string, FallbackWatermarkEntry> = {};
  try {
    const raw = window.localStorage.getItem(FALLBACK_SEEN_STORAGE_KEY);
    if (raw) {
      map = JSON.parse(raw) as Record<string, FallbackWatermarkEntry>;
    }
  } catch {
    map = {};
  }

  const prev = map[folderKey];
  let maxLastModified = prev?.maxLastModified ?? 0;
  for (const file of imageFiles) {
    if (file.lastModified > maxLastModified) {
      maxLastModified = file.lastModified;
    }
  }

  let candidates: File[] = [];
  let limit = MAX_BATCH_OCR_FILES;

  if (mode === "today") {
    const startOfToday = getStartOfTodayBangkokMs();
    candidates = imageFiles.filter((file) => file.lastModified >= startOfToday);
  } else if (mode === "latest5") {
    candidates = imageFiles;
    limit = 5;
  } else {
    // newOnly: only files strictly newer than previous watermark (or first time -> baseline only)
    if (!prev) {
      candidates = [];
    } else {
      const prevNames = new Set(prev.recentNames ?? []);
      candidates = imageFiles.filter(
        (file) =>
          file.lastModified > prev.maxLastModified ||
          (file.lastModified === prev.maxLastModified && !prevNames.has(file.name))
      );
    }
  }

  candidates.sort((a, b) => b.lastModified - a.lastModified);
  const truncatedCount = Math.max(0, candidates.length - limit);
  const selectedFiles = candidates
    .slice(0, limit)
    .map((file) => normalizeImageFile(file));

  // Save compact watermark (names at maxLastModified only)
  const namesAtMax = imageFiles
    .filter((f) => f.lastModified === maxLastModified)
    .map((f) => f.name)
    .slice(0, 50);

  map[folderKey] = {
    maxLastModified,
    recentNames: namesAtMax,
  };

  try {
    window.localStorage.setItem(FALLBACK_SEEN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues cleanly
  }

  return { selectedFiles, totalImages, truncatedCount };
}
