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
const FALLBACK_SEEN_STORAGE_KEY = "slipledger-fallback-folder-seen-v1";
const MAX_SEEN_KEYS = 5000;
const MAX_SCAN_DEPTH = 4;

export type FolderPermissionState = "granted" | "prompt" | "denied";
export type FolderImportMode = "latest5" | "all" | "newOnly";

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
  seenKeys: string[];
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

export interface ScannedSlipFile {
  file: File;
  relativePath: string;
  name: string;
  size: number;
  lastModified: number;
  type: string;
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

export function buildFileFingerprint(
  file: Pick<FileMetaLike, "name" | "size" | "lastModified" | "relativePath">
): string {
  const idPart = file.relativePath || file.name;
  return `${idPart}::${file.size}::${file.lastModified}`;
}

export function diffNewSlipFiles<T extends FileMetaLike>(
  files: T[],
  existingSeenKeys: Iterable<string>
): {
  newFiles: T[];
  nextSeenKeys: string[];
  totalImages: number;
} {
  const seenSet = new Set(existingSeenKeys);
  const imageFiles = files.filter((file) => isSupportedSlipImage(file));
  const newFiles: T[] = [];

  for (const file of imageFiles) {
    const key = buildFileFingerprint(file);
    if (!seenSet.has(key)) {
      newFiles.push(file);
      seenSet.add(key);
    }
  }

  newFiles.sort((a, b) => a.lastModified - b.lastModified);

  const allKeys = Array.from(seenSet);
  const trimmedKeys =
    allKeys.length > MAX_SEEN_KEYS ? allKeys.slice(allKeys.length - MAX_SEEN_KEYS) : allKeys;

  return {
    newFiles,
    nextSeenKeys: trimmedKeys,
    totalImages: imageFiles.length,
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

export async function listImagesInDirectory(
  handle: ExtendedDirectoryHandle,
  maxDepth = MAX_SCAN_DEPTH,
  prefix = ""
): Promise<ScannedSlipFile[]> {
  const results: ScannedSlipFile[] = [];

  for await (const entry of handle.values()) {
    const entryName = entry.name;
    if (entryName.startsWith(".")) {
      continue;
    }

    const relPath = prefix ? `${prefix}/${entryName}` : entryName;

    if (entry.kind === "directory") {
      if (maxDepth > 0) {
        try {
          const nested = await listImagesInDirectory(
            entry as ExtendedDirectoryHandle,
            maxDepth - 1,
            relPath
          );
          results.push(...nested);
        } catch {
          // Skip unreadable subdirectories
        }
      }
      continue;
    }

    if (entry.kind !== "file") continue;

    try {
      const rawFile = await (entry as FileSystemFileHandle).getFile();
      if (rawFile.size <= 0 || !isSupportedSlipImage(rawFile)) {
        continue;
      }
      const normalized = normalizeImageFile(rawFile);
      results.push({
        file: normalized,
        relativePath: relPath,
        name: normalized.name,
        size: normalized.size,
        lastModified: normalized.lastModified,
        type: normalized.type,
      });
    } catch {
      // Skip files that are still being written or locked by OS
    }
  }

  return results;
}

export async function scanFolderForNewImages(
  record: WatchedFolderRecord
): Promise<{
  newFiles: File[];
  updatedRecord: WatchedFolderRecord;
}> {
  const scanned = await listImagesInDirectory(record.handle);
  const { newFiles, nextSeenKeys, totalImages } = diffNewSlipFiles(scanned, record.seenKeys);

  const updatedRecord: WatchedFolderRecord = {
    ...record,
    seenKeys: nextSeenKeys,
    lastKnownCount: totalImages,
    lastScanAt: new Date().toISOString(),
  };

  return {
    newFiles: newFiles.map((item) => item.file),
    updatedRecord,
  };
}

export async function getLatestImagesFromFolder(
  handle: ExtendedDirectoryHandle,
  limit?: number
): Promise<{ files: File[]; totalImages: number }> {
  const scanned = await listImagesInDirectory(handle);
  scanned.sort((a, b) => b.lastModified - a.lastModified);
  const selected = typeof limit === "number" ? scanned.slice(0, Math.max(1, limit)) : scanned;
  return {
    files: selected.map((item) => item.file),
    totalImages: scanned.length,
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

export function diffFallbackDirectorySelection(
  rawFiles: File[],
  folderKey: string,
  mode: FolderImportMode = "latest5"
): { selectedFiles: File[]; totalImages: number; skippedExisting: number } {
  const imageItems = rawFiles
    .filter((file) => file.size > 0 && isSupportedSlipImage(file))
    .map((file) => {
      const normalized = normalizeImageFile(file);
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      return {
        file: normalized,
        relativePath: rel,
        name: normalized.name,
        size: normalized.size,
        lastModified: normalized.lastModified,
        type: normalized.type,
      };
    });

  let map: Record<string, string[]> = {};
  try {
    const raw = window.localStorage.getItem(FALLBACK_SEEN_STORAGE_KEY);
    if (raw) {
      map = JSON.parse(raw) as Record<string, string[]>;
    }
  } catch {
    map = {};
  }

  const prevSeen = map[folderKey] ?? [];
  const { newFiles, nextSeenKeys, totalImages } = diffNewSlipFiles(imageItems, prevSeen);

  map[folderKey] = nextSeenKeys;
  try {
    window.localStorage.setItem(FALLBACK_SEEN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues cleanly
  }

  if (mode === "all") {
    const allSorted = [...imageItems].sort((a, b) => b.lastModified - a.lastModified);
    return {
      selectedFiles: allSorted.map((item) => item.file),
      totalImages,
      skippedExisting: 0,
    };
  }

  if (mode === "latest5") {
    // If there are new unseen files, prioritize them (newest up to 5 if first time);
    // if user already saw all files, still pull latest 5 so choosing "latest5" always works as expected.
    const pool = newFiles.length > 0 ? newFiles : imageItems;
    const latest = [...pool].sort((a, b) => b.lastModified - a.lastModified).slice(0, 5);
    return {
      selectedFiles: latest.map((item) => item.file),
      totalImages,
      skippedExisting: Math.max(0, totalImages - latest.length),
    };
  }

  // newOnly
  return {
    selectedFiles: newFiles.map((item) => item.file),
    totalImages,
    skippedExisting: Math.max(0, totalImages - newFiles.length),
  };
}
