const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|bmp|gif|heic|heif)$/i;
const IGNORED_TEMP_REGEX = /(^\.|^thumbs\.db$|\.(tmp|part|crdownload|download)$)/i;

const DB_NAME = "slipledger-folders-v1";
const DB_VERSION = 1;
const STORE_NAME = "folders";
const FALLBACK_SEEN_STORAGE_KEY = "slipledger-fallback-folder-seen-v1";
const MAX_SEEN_KEYS = 5000;

export type FolderPermissionState = "granted" | "prompt" | "denied";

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

export function buildFileFingerprint(file: Pick<FileMetaLike, "name" | "size" | "lastModified">): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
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

export async function listImagesInDirectory(handle: ExtendedDirectoryHandle): Promise<File[]> {
  const files: File[] = [];
  for await (const entry of handle.values()) {
    if (entry.kind !== "file") continue;
    if (!isSupportedSlipImage({ name: entry.name })) continue;
    try {
      const file = await (entry as FileSystemFileHandle).getFile();
      if (file.size > 0 && isSupportedSlipImage(file)) {
        files.push(file);
      }
    } catch {
      // Skip files that are still being written or locked by OS
    }
  }
  return files;
}

export async function scanFolderForNewImages(
  record: WatchedFolderRecord
): Promise<{
  newFiles: File[];
  updatedRecord: WatchedFolderRecord;
}> {
  const files = await listImagesInDirectory(record.handle);
  const { newFiles, nextSeenKeys, totalImages } = diffNewSlipFiles(files, record.seenKeys);

  const updatedRecord: WatchedFolderRecord = {
    ...record,
    seenKeys: nextSeenKeys,
    lastKnownCount: totalImages,
    lastScanAt: new Date().toISOString(),
  };

  return { newFiles, updatedRecord };
}

export async function getLatestImagesFromFolder(
  handle: ExtendedDirectoryHandle,
  limit = 5
): Promise<File[]> {
  const files = await listImagesInDirectory(handle);
  files.sort((a, b) => b.lastModified - a.lastModified);
  return files.slice(0, Math.max(1, limit));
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
  files: File[],
  folderKey: string
): { newFiles: File[]; totalImages: number } {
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
  const { newFiles, nextSeenKeys, totalImages } = diffNewSlipFiles(files, prevSeen);

  map[folderKey] = nextSeenKeys;
  try {
    window.localStorage.setItem(FALLBACK_SEEN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues cleanly
  }

  return { newFiles, totalImages };
}
