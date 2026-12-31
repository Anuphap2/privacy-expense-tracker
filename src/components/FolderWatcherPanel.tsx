import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  LockOpen,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import { upgradeGuestAccount } from "../lib/api";
import type { ThemeMode } from "../lib/theme";
import type { AuthUser } from "../types";
import {
  createFolderObserver,
  listImageEntriesFast,
  loadWatchedFolders,
  MAX_BATCH_OCR_FILES,
  MAX_MONTH_IMPORT_FILES,
  pickSlipFolder,
  pickSlipsFromDirectoryByMode,
  queryFolderPermission,
  removeWatchedFolder,
  requestFolderPermission,
  saveWatchedFolder,
  scanFolderForNewImages,
  selectFromFallbackDirectory,
  supportsDirectoryPicker,
  supportsFileSystemObserver,
  type FileSystemObserverLike,
  type FolderImportMode,
  type FolderPermissionState,
  type FolderScanProgress,
  type WatchedFolderRecord,
} from "../lib/folderWatcher";
import {
  formatMonthLabel,
  formatShortMonthLabel,
  getAvatarInitial,
  getCurrentMonthValue,
  shiftMonthValue,
} from "../lib/format";
import { Modal } from "./Modal";
import type { ToastVariant } from "./ToastContainer";

const IMPORT_MODES: Array<{ value: FolderImportMode; label: string }> = [
  { value: "sinceMonth", label: "เลือกเดือน" },
  { value: "today", label: "วันนี้" },
  { value: "newOnly", label: "รูปใหม่" },
];

const POLL_INTERVAL_FAST_MS = 4000;
const POLL_INTERVAL_LARGE_MS = 8000;

export interface PendingPermissionFolder {
  id: string;
  label: string;
}

interface FolderWatcherModalProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser | null;
  onUserUpdated: (user: AuthUser) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onDeleteAllTransactions: () => Promise<void>;
  deletingAll: boolean;
  onLogout: () => void;
  ocrProcessing: boolean;
  autoSave: boolean;
  onToggleAutoSave: () => void;
  onActiveCountChange: (count: number) => void;
  onPendingPermissionChange: (folders: PendingPermissionFolder[]) => void;
  reconnectTrigger: number;
  onNewSlipsDetected: (files: File[], sourceLabel: string) => void;
  onExportCsv?: () => void;
  canExportCsv?: boolean;
  onNotify: (variant: ToastVariant, title: string, description?: string) => void;
}

export function FolderWatcherPanel({
  open,
  onClose,
  user,
  onUserUpdated,
  theme,
  onToggleTheme,
  onDeleteAllTransactions,
  deletingAll,
  onLogout,
  ocrProcessing,
  autoSave,
  onToggleAutoSave,
  onActiveCountChange,
  onPendingPermissionChange,
  reconnectTrigger,
  onNewSlipsDetected,
  onExportCsv,
  canExportCsv = false,
  onNotify,
}: FolderWatcherModalProps) {
  const [folders, setFolders] = useState<WatchedFolderRecord[]>([]);
  const [permissions, setPermissions] = useState<Record<string, FolderPermissionState>>({});
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<FolderScanProgress | null>(null);
  const [busyPicking, setBusyPicking] = useState(false);
  const [importMode, setImportMode] = useState<FolderImportMode>("sinceMonth");
  const [sinceMonth, setSinceMonth] = useState<string>(() => getCurrentMonthValue());
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeUsername, setUpgradeUsername] = useState("");
  const [upgradePassword, setUpgradePassword] = useState("");
  const [upgrading, setUpgrading] = useState(false);
  const [upgradeError, setUpgradeError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteAll(false);
      setUpgradeOpen(false);
      setUpgradeError(null);
    }
  }, [open]);

  async function handleUpgradeSubmit(event: FormEvent) {
    event.preventDefault();
    if (!upgradeUsername.trim() || !upgradePassword) {
      setUpgradeError("ใส่ชื่อผู้ใช้และรหัสผ่านให้ครบ");
      return;
    }
    setUpgrading(true);
    setUpgradeError(null);
    try {
      const updated = await upgradeGuestAccount(upgradeUsername.trim(), upgradePassword);
      onUserUpdated(updated);
      setUpgradeOpen(false);
      setUpgradeUsername("");
      setUpgradePassword("");
      onNotify("success", `ตั้งชื่อผู้ใช้ @${updated.username} แล้ว`, "ใช้ชื่อนี้ล็อกอินบนเครื่องอื่นได้เลย");
    } catch (err) {
      setUpgradeError(err instanceof Error ? err.message : "บันทึกบัญชีไม่สำเร็จ");
    } finally {
      setUpgrading(false);
    }
  }

  const currentMonth = getCurrentMonthValue();
  const prevMonth = shiftMonthValue(currentMonth, -1);
  const threeMonthsAgo = shiftMonthValue(currentMonth, -2);
  const shortSinceLabel = formatShortMonthLabel(sinceMonth);

  const fallbackInputRef = useRef<HTMLInputElement | null>(null);
  const foldersRef = useRef<WatchedFolderRecord[]>([]);
  const permissionsRef = useRef<Record<string, FolderPermissionState>>({});
  const scanningLockRef = useRef<Set<string>>(new Set());
  const pendingRescanIdsRef = useRef<Set<string>>(new Set());
  const ocrProcessingRef = useRef(ocrProcessing);
  const onNewSlipsDetectedRef = useRef(onNewSlipsDetected);
  const onNotifyRef = useRef(onNotify);
  const initialCatchupDoneRef = useRef(false);

  foldersRef.current = folders;
  permissionsRef.current = permissions;
  ocrProcessingRef.current = ocrProcessing;
  onNewSlipsDetectedRef.current = onNewSlipsDetected;
  onNotifyRef.current = onNotify;

  const fsApiSupported = supportsDirectoryPicker();
  const observerSupported = supportsFileSystemObserver();

  // Report active watcher count & any folders needing 1-tap permission reconnect after reload
  useEffect(() => {
    const active = folders.filter(
      (folder) => folder.autoWatch && permissions[folder.id] === "granted"
    ).length;
    onActiveCountChange(active);

    const pending = folders
      .filter((folder) => folder.autoWatch && permissions[folder.id] && permissions[folder.id] !== "granted")
      .map((folder) => ({ id: folder.id, label: folder.label }));
    onPendingPermissionChange(pending);
  }, [folders, permissions, onActiveCountChange, onPendingPermissionChange]);

  useEffect(() => {
    let active = true;
    loadWatchedFolders()
      .then(async (saved) => {
        if (!active) return;
        const permMap: Record<string, FolderPermissionState> = {};
        for (const folder of saved) {
          permMap[folder.id] = await queryFolderPermission(folder.handle);
        }
        if (!active) return;
        setFolders(saved);
        setPermissions(permMap);
      })
      .finally(() => {
        if (active) setLoadingFolders(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const runFolderScan = useCallback(
    async (folderId: string, options?: { silentIfEmpty?: boolean }) => {
      if (ocrProcessingRef.current) {
        pendingRescanIdsRef.current.add(folderId);
        return;
      }
      if (scanningLockRef.current.has(folderId)) {
        pendingRescanIdsRef.current.add(folderId);
        return;
      }
      const target = foldersRef.current.find((item) => item.id === folderId);
      if (!target) return;

      const perm = await queryFolderPermission(target.handle);
      setPermissions((prev) => (prev[folderId] === perm ? prev : { ...prev, [folderId]: perm }));
      if (perm !== "granted") {
        if (!options?.silentIfEmpty) {
          onNotifyRef.current("warning", `กด "อนุญาต" ที่โฟลเดอร์ ${target.label} ก่อน`);
        }
        return;
      }

      scanningLockRef.current.add(folderId);
      setScanningId(folderId);

      try {
        const { newFiles, updatedRecord } = await scanFolderForNewImages(target);
        await saveWatchedFolder(updatedRecord);
        setFolders((prev) =>
          prev.map((item) => (item.id === folderId ? updatedRecord : item))
        );

        if (newFiles.length > 0) {
          onNotifyRef.current("info", `พบสลิปใหม่ ${newFiles.length} รูปใน ${updatedRecord.label}`);
          onNewSlipsDetectedRef.current(newFiles, updatedRecord.label);
        } else if (!options?.silentIfEmpty) {
          onNotifyRef.current("info", `ยังไม่มีรูปใหม่ใน ${updatedRecord.label}`);
        }
      } catch (err) {
        if (!options?.silentIfEmpty) {
          onNotifyRef.current(
            "error",
            `อ่านโฟลเดอร์ ${target.label} ไม่ได้`,
            err instanceof Error ? err.message : undefined
          );
        }
      } finally {
        scanningLockRef.current.delete(folderId);
        setScanningId((current) => (current === folderId ? null : current));
      }
    },
    []
  );

  // Flush any queued folder rescans immediately once OCR finishes
  useEffect(() => {
    if (ocrProcessing || pendingRescanIdsRef.current.size === 0) return;
    const queued = Array.from(pendingRescanIdsRef.current);
    pendingRescanIdsRef.current.clear();
    for (const folderId of queued) {
      void runFolderScan(folderId, { silentIfEmpty: true });
    }
  }, [ocrProcessing, runFolderScan]);

  // Immediate catch-up scan on mount for folders that already have granted permission
  useEffect(() => {
    if (loadingFolders || initialCatchupDoneRef.current) return;
    initialCatchupDoneRef.current = true;
    for (const folder of folders) {
      if (folder.autoWatch && permissions[folder.id] === "granted") {
        void runFolderScan(folder.id, { silentIfEmpty: true });
      }
    }
  }, [loadingFolders, folders, permissions, runFolderScan]);

  // Handle 1-tap reconnect triggered from the main screen banner
  useEffect(() => {
    if (reconnectTrigger <= 0) return;
    void (async () => {
      const pending = foldersRef.current.filter(
        (folder) => folder.autoWatch && permissionsRef.current[folder.id] !== "granted"
      );
      for (const folder of pending) {
        const granted = await requestFolderPermission(folder.handle);
        setPermissions((prev) => ({
          ...prev,
          [folder.id]: granted ? "granted" : "denied",
        }));
        if (granted) {
          onNotifyRef.current("success", `กลับมาเฝ้าดู ${folder.label} แล้ว`);
          await runFolderScan(folder.id, { silentIfEmpty: true });
        }
      }
    })();
  }, [reconnectTrigger, runFolderScan]);

  // Keeps watching in the background even when modal is closed or window is behind another app
  useEffect(() => {
    if (!fsApiSupported || !observerSupported) return;

    const activeObservers: FileSystemObserverLike[] = [];
    const timers = new Map<string, number>();

    for (const folder of folders) {
      if (!folder.autoWatch || permissions[folder.id] !== "granted") continue;
      const observer = createFolderObserver(() => {
        const prevTimer = timers.get(folder.id);
        if (prevTimer) window.clearTimeout(prevTimer);
        const timerId = window.setTimeout(() => {
          void runFolderScan(folder.id, { silentIfEmpty: true });
        }, 600);
        timers.set(folder.id, timerId);
      });
      if (observer) {
        void observer.observe(folder.handle, { recursive: true }).catch(() => {});
        activeObservers.push(observer);
      }
    }

    return () => {
      for (const timerId of timers.values()) window.clearTimeout(timerId);
      for (const observer of activeObservers) observer.disconnect();
    };
  }, [folders, permissions, fsApiSupported, observerSupported, runFolderScan]);

  useEffect(() => {
    if (!fsApiSupported) return;

    const activeFolders = folders.filter(
      (folder) => folder.autoWatch && permissions[folder.id] === "granted"
    );
    if (activeFolders.length === 0) return;

    const hasLargeFolder = activeFolders.some((f) => f.lastKnownCount > 1000);
    const pollMs = hasLargeFolder ? POLL_INTERVAL_LARGE_MS : POLL_INTERVAL_FAST_MS;

    const scanAllActive = () => {
      if (ocrProcessingRef.current) return;
      for (const folder of foldersRef.current) {
        if (folder.autoWatch && permissionsRef.current[folder.id] === "granted") {
          void runFolderScan(folder.id, { silentIfEmpty: true });
        }
      }
    };

    const intervalId = window.setInterval(scanAllActive, pollMs);
    window.addEventListener("focus", scanAllActive);
    document.addEventListener("visibilitychange", scanAllActive);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", scanAllActive);
      document.removeEventListener("visibilitychange", scanAllActive);
    };
  }, [folders, permissions, fsApiSupported, runFolderScan]);

  async function handleAddFolder() {
    setBusyPicking(true);
    setScanProgress(null);

    try {
      const handle = await pickSlipFolder();
      const nowIso = new Date().toISOString();
      const label = handle.name;

      let allPaths: string[] = [];
      let selectedFiles: File[] = [];
      let totalImages = 0;
      let truncatedCount = 0;

      if (importMode === "newOnly") {
        setScanProgress({ phase: "listing", processed: 0, total: 0 });
        const entries = await listImageEntriesFast(handle, (progress) => setScanProgress(progress));
        allPaths = entries.map((entry) => entry.relativePath);
        totalImages = entries.length;
      } else {
        const result = await pickSlipsFromDirectoryByMode(
          handle,
          importMode,
          (progress) => setScanProgress(progress),
          importMode === "sinceMonth" ? { sinceMonth } : undefined
        );
        allPaths = result.allPaths;
        selectedFiles = result.files;
        totalImages = result.totalImages;
        truncatedCount = result.truncatedCount;
      }

      // Reuse existing record ID if user picked the exact same folder again (avoids duplicates)
      let existingId: string | null = null;
      for (const existing of foldersRef.current) {
        try {
          if (await existing.handle.isSameEntry(handle)) {
            existingId = existing.id;
            break;
          }
        } catch {
          if (existing.folderName === handle.name) {
            existingId = existing.id;
            break;
          }
        }
      }

      const record: WatchedFolderRecord = {
        id: existingId ?? crypto.randomUUID(),
        label,
        folderName: handle.name,
        handle,
        autoWatch: true,
        autoOcr: true,
        sinceMonth: importMode === "sinceMonth" ? sinceMonth : undefined,
        seenPaths: allPaths,
        lastScanAt: nowIso,
        lastKnownCount: totalImages,
        createdAt: nowIso,
      };

      await saveWatchedFolder(record);
      setFolders((prev) =>
        existingId ? prev.map((f) => (f.id === existingId ? record : f)) : [...prev, record]
      );
      setPermissions((prev) => ({ ...prev, [record.id]: "granted" }));

      if (selectedFiles.length > 0) {
        const rangeText =
          importMode === "sinceMonth"
            ? `ตั้งแต่ ${shortSinceLabel} (${selectedFiles.length} รูป${truncatedCount > 0 ? `, จำกัดรอบละ ${MAX_MONTH_IMPORT_FILES} รูป` : ""})`
            : `กำลังอ่าน ${selectedFiles.length} รูป`;
        onNotify("success", `เริ่มเฝ้าดู ${label} แล้ว`, rangeText);
        onNewSlipsDetected(selectedFiles, label);
        onClose();
      } else if (importMode === "newOnly") {
        onNotify("success", `เริ่มเฝ้าดู ${label} แล้ว`, "มีรูปใหม่เข้ามาจะอ่านให้อัตโนมัติ");
      } else if (importMode === "sinceMonth") {
        onNotify(
          "info",
          `เพิ่ม ${label} แล้ว`,
          `ไม่พบสลิปตั้งแต่ ${shortSinceLabel} แต่เริ่มเฝ้าดูรูปใหม่ให้แล้ว`
        );
      } else {
        onNotify("info", `เพิ่ม ${label} แล้ว`, "วันนี้ยังไม่มีสลิปใหม่ แต่เริ่มเฝ้าดูให้แล้ว");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      onNotify("error", "เลือกโฟลเดอร์ไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setBusyPicking(false);
      setScanProgress(null);
    }
  }

  async function handleGrantPermission(folder: WatchedFolderRecord) {
    const granted = await requestFolderPermission(folder.handle);
    setPermissions((prev) => ({ ...prev, [folder.id]: granted ? "granted" : "denied" }));
    if (granted) {
      await runFolderScan(folder.id, { silentIfEmpty: false });
    }
  }

  async function handleToggleWatch(folder: WatchedFolderRecord) {
    const updated: WatchedFolderRecord = { ...folder, autoWatch: !folder.autoWatch };
    await saveWatchedFolder(updated);
    setFolders((prev) => prev.map((item) => (item.id === folder.id ? updated : item)));
  }

  async function handlePullRange(folder: WatchedFolderRecord) {
    const perm = await queryFolderPermission(folder.handle);
    if (perm !== "granted") {
      const granted = await requestFolderPermission(folder.handle);
      setPermissions((prev) => ({ ...prev, [folder.id]: granted ? "granted" : "denied" }));
      if (!granted) return;
    }

    const pullMode = importMode === "today" ? "today" : "sinceMonth";
    setBusyPicking(true);
    setScanProgress({ phase: "listing", processed: 0, total: 0 });
    try {
      const { files, truncatedCount } = await pickSlipsFromDirectoryByMode(
        folder.handle,
        pullMode,
        (p) => setScanProgress(p),
        pullMode === "sinceMonth" ? { sinceMonth } : undefined
      );
      if (files.length === 0) {
        onNotify(
          "info",
          pullMode === "today"
            ? `วันนี้ยังไม่มีสลิปใน ${folder.label}`
            : `ไม่พบสลิปตั้งแต่ ${shortSinceLabel} ใน ${folder.label}`
        );
        return;
      }
      if (truncatedCount > 0) {
        onNotify(
          "info",
          `กำลังอ่าน ${files.length} รูปจาก ${folder.label}`,
          `จำกัดรอบละ ${pullMode === "sinceMonth" ? MAX_MONTH_IMPORT_FILES : MAX_BATCH_OCR_FILES} รูป`
        );
      }
      onNewSlipsDetected(files, folder.label);
      onClose();
    } catch (err) {
      onNotify("error", "ดึงสลิปไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setBusyPicking(false);
      setScanProgress(null);
    }
  }

  async function handleDeleteFolder(folder: WatchedFolderRecord) {
    await removeWatchedFolder(folder.id);
    setFolders((prev) => prev.filter((item) => item.id !== folder.id));
    onNotify("info", `เอาโฟลเดอร์ ${folder.label} ออกแล้ว`);
  }

  function handleFallbackFolderPick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) {
      onNotify(
        "warning",
        "เบราว์เซอร์ไม่รองรับการเลือกทั้งโฟลเดอร์",
        'กดปุ่ม "เพิ่มสลิป" หน้าแรกเพื่อเลือกหลายรูปจากอัลบั้มแทนได้เลย'
      );
      return;
    }

    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
    const rootName = firstRel.split("/")[0] || "folder";
    const { selectedFiles, truncatedCount } = selectFromFallbackDirectory(
      files,
      rootName,
      importMode,
      importMode === "sinceMonth" ? { sinceMonth } : undefined
    );

    if (selectedFiles.length === 0) {
      onNotify(
        "info",
        importMode === "sinceMonth"
          ? `ไม่พบสลิปตั้งแต่ ${shortSinceLabel} ใน ${rootName}`
          : `ยังไม่พบสลิปใหม่ใน ${rootName}`
      );
      return;
    }

    const cap = importMode === "sinceMonth" ? MAX_MONTH_IMPORT_FILES : MAX_BATCH_OCR_FILES;
    onNotify(
      "success",
      `กำลังอ่าน ${selectedFiles.length} รูปจาก ${rootName}`,
      truncatedCount > 0 ? `จำกัดรอบละ ${cap} รูป` : undefined
    );
    onNewSlipsDetected(selectedFiles, rootName);
    onClose();
  }

  return (
    <Modal open={open} title="ตั้งค่า" onClose={onClose}>
      <div className="space-y-6">
        {user && (
          <section className="rounded-2xl bg-[var(--bg-subtle)] p-4">
            <div className="flex items-center gap-3">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 shrink-0 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[16px] font-bold text-white">
                  {getAvatarInitial(user.name)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{user.name}</p>
                <p className="truncate text-[13px] text-[var(--text-muted)]">
                  {user.email
                    ? user.email
                    : user.username
                      ? `@${user.username}`
                      : user.provider === "guest"
                        ? "สมุดบัญชีเฉพาะเครื่องนี้"
                        : "เข้าใช้งานด้วยรหัส PIN"}
                </p>
              </div>
            </div>

            {user.provider === "guest" && !upgradeOpen && (
              <button
                type="button"
                onClick={() => setUpgradeOpen(true)}
                className="btn btn-surface mt-3 w-full"
              >
                <UserRoundCheck className="h-[18px] w-[18px]" aria-hidden="true" />
                ตั้งชื่อผู้ใช้เพื่อซิงก์กับเครื่องอื่น
              </button>
            )}

            {user.provider === "guest" && upgradeOpen && (
              <form onSubmit={handleUpgradeSubmit} className="mt-3 space-y-3 border-t border-[var(--border-hairline)] pt-3">
                <p className="text-[13px] text-[var(--text-muted)]">
                  รายการที่จดไว้ทั้งหมดจะอยู่ครบ และนำไปล็อกอินบนมือถือหรือคอมเครื่องอื่นได้
                </p>
                <div>
                  <label htmlFor="upgrade-username" className="label">
                    ชื่อผู้ใช้ (a-z, 0-9)
                  </label>
                  <input
                    id="upgrade-username"
                    type="text"
                    required
                    disabled={upgrading}
                    value={upgradeUsername}
                    onChange={(event) => setUpgradeUsername(event.target.value)}
                    placeholder="เช่น somchai"
                    className="field bg-[var(--bg-surface)]"
                  />
                </div>
                <div>
                  <label htmlFor="upgrade-password" className="label">
                    รหัสผ่าน (อย่างน้อย 8 ตัว)
                  </label>
                  <input
                    id="upgrade-password"
                    type="password"
                    required
                    disabled={upgrading}
                    value={upgradePassword}
                    onChange={(event) => setUpgradePassword(event.target.value)}
                    className="field bg-[var(--bg-surface)]"
                  />
                </div>
                {upgradeError && (
                  <p role="alert" className="form-error">
                    {upgradeError}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={upgrading}
                    onClick={() => setUpgradeOpen(false)}
                    className="btn btn-surface"
                  >
                    ยกเลิก
                  </button>
                  <button type="submit" disabled={upgrading} className="btn btn-primary">
                    {upgrading ? "กำลังบันทึก" : "บันทึกบัญชี"}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        <section className="divide-y divide-[var(--border-hairline)]">
          <div className="flex min-h-14 items-center justify-between gap-3 py-2">
            <p className="text-[15px] font-medium">สีหน้าจอ</p>
            <div className="seg" role="group" aria-label="สีหน้าจอ">
              <button
                type="button"
                aria-pressed={theme === "light"}
                onClick={() => theme !== "light" && onToggleTheme()}
              >
                สว่าง
              </button>
              <button
                type="button"
                aria-pressed={theme === "dark"}
                onClick={() => theme !== "dark" && onToggleTheme()}
              >
                มืด
              </button>
            </div>
          </div>
          <div className="flex min-h-14 items-center justify-between gap-4 py-2.5">
            <div>
              <p id="auto-save-label" className="text-[15px] font-medium">
                อ่านสลิปแล้วบันทึกเลย
              </p>
              <p className="text-[13px] text-[var(--text-muted)]">ปิดไว้ถ้าอยากตรวจเองทุกใบ</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoSave}
              aria-labelledby="auto-save-label"
              onClick={onToggleAutoSave}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors before:absolute before:-inset-2 before:content-[''] ${
                autoSave ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"
              }`}
            >
              <span
                className={`inline-block h-6 w-6 rounded-full bg-white transition-transform duration-200 ${
                  autoSave ? "translate-x-7" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </section>

        <section className="space-y-3">
          <div>
            <h3 className="text-[17px] font-semibold">โฟลเดอร์สลิป</h3>
            <p className="text-[15px] text-[var(--text-muted)]">
              {fsApiSupported
                ? "เลือกครั้งเดียว มีสลิปใหม่เมื่อไรแอปจดให้เอง"
                : "เบราว์เซอร์นี้เฝ้าโฟลเดอร์อัตโนมัติไม่ได้ เลือกสลิปทีละรอบ หรือเพิ่ม DogSearch ไว้หน้าโฮมเพื่อแชร์สลิปจากแอปธนาคารแทน"}
            </p>
          </div>

          {fsApiSupported && !loadingFolders && folders.length > 0 && (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {folders.map((folder) => {
                const granted = (permissions[folder.id] ?? "prompt") === "granted";
                const isScanning = scanningId === folder.id;
                return (
                  <li key={folder.id} className="py-2.5">
                    <div className="flex items-center gap-1">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium">{folder.label}</p>
                        <p className="text-[13px] text-[var(--text-muted)]">
                          {folder.lastKnownCount.toLocaleString("th-TH")} รูป ·{" "}
                          {!granted ? "ต้องอนุญาตอีกครั้ง" : folder.autoWatch ? "กำลังเฝ้าดู" : "หยุดไว้"}
                        </p>
                      </div>
                      {granted && (
                        <>
                          <button
                            type="button"
                            disabled={isScanning || ocrProcessing}
                            onClick={() => void runFolderScan(folder.id, { silentIfEmpty: false })}
                            aria-label={`หารูปใหม่ใน ${folder.label}`}
                            className="icon-btn"
                          >
                            <RefreshCw
                              className={`h-5 w-5 ${isScanning ? "animate-spin" : ""}`}
                              aria-hidden="true"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleWatch(folder)}
                            aria-label={folder.autoWatch ? `หยุดเฝ้า ${folder.label}` : `เฝ้า ${folder.label} ต่อ`}
                            className="icon-btn"
                          >
                            {folder.autoWatch ? (
                              <Pause className="h-5 w-5" aria-hidden="true" />
                            ) : (
                              <Play className="h-5 w-5" aria-hidden="true" />
                            )}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteFolder(folder)}
                        aria-label={`เอา ${folder.label} ออก`}
                        className="icon-btn"
                      >
                        <Trash2 className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                    {granted ? (
                      <button
                        type="button"
                        disabled={ocrProcessing || busyPicking}
                        onClick={() => void handlePullRange(folder)}
                        className="btn btn-text -ml-2"
                      >
                        <CalendarClock className="h-[18px] w-[18px]" aria-hidden="true" />
                        {importMode === "today" ? "อ่านสลิปของวันนี้" : `อ่านย้อนตั้งแต่ ${shortSinceLabel}`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleGrantPermission(folder)}
                        className="btn mt-1 bg-[var(--warn-tint)] text-[var(--warn)]"
                      >
                        <LockOpen className="h-[18px] w-[18px]" aria-hidden="true" />
                        อนุญาตให้เปิดโฟลเดอร์นี้
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div>
            <p className="label">เริ่มอ่านจาก</p>
            <div className="seg" role="group" aria-label="เริ่มอ่านจาก">
              {IMPORT_MODES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setImportMode(option.value)}
                  aria-pressed={importMode === option.value}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {importMode === "sinceMonth" && (
            <div>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSinceMonth((prev) => shiftMonthValue(prev, -1))}
                  aria-label="ย้อนไปเดือนก่อนหน้า"
                  className="icon-btn"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <span className="text-[15px] font-semibold" aria-live="polite">
                  ตั้งแต่ {formatMonthLabel(sinceMonth)}
                </span>
                <button
                  type="button"
                  disabled={sinceMonth >= currentMonth}
                  onClick={() =>
                    setSinceMonth((prev) => (prev < currentMonth ? shiftMonthValue(prev, 1) : prev))
                  }
                  aria-label="เลื่อนไปเดือนถัดไป"
                  className="icon-btn"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {[
                  { label: "เดือนนี้", value: currentMonth },
                  { label: "เดือนที่แล้ว", value: prevMonth },
                  { label: "3 เดือน", value: threeMonthsAgo },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setSinceMonth(preset.value)}
                    aria-pressed={sinceMonth === preset.value}
                    className="chip justify-center px-1"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!fsApiSupported && (
            <input
              ref={fallbackInputRef}
              type="file"
              multiple
              webkitdirectory=""
              onChange={handleFallbackFolderPick}
              className="sr-only"
              tabIndex={-1}
              aria-label="เลือกโฟลเดอร์สลิป"
            />
          )}
          <button
            type="button"
            disabled={ocrProcessing || busyPicking}
            onClick={() => (fsApiSupported ? void handleAddFolder() : fallbackInputRef.current?.click())}
            className="btn btn-primary w-full"
          >
            <FolderPlus className="h-5 w-5" aria-hidden="true" />
            {busyPicking ? "กำลังดูรูปในโฟลเดอร์" : "เลือกโฟลเดอร์"}
          </button>

          {scanProgress && (
            <p className="text-[13px] text-[var(--text-muted)]" aria-live="polite">
              {scanProgress.phase === "listing"
                ? `เจอแล้ว ${scanProgress.processed.toLocaleString("th-TH")} รูป`
                : `กำลังคัดสลิป ${scanProgress.processed} จาก ${scanProgress.total}`}
            </p>
          )}
        </section>

        <section className="space-y-1 border-t border-[var(--border-hairline)] pt-3">
          {onExportCsv && (
            <button
              type="button"
              disabled={!canExportCsv}
              onClick={() => {
                onExportCsv();
                onClose();
              }}
              className="btn w-full text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
            >
              <Download className="h-5 w-5" aria-hidden="true" />
              ส่งออกรายการเดือนนี้เป็น CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="btn w-full text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
            ออกจากระบบ
          </button>
          {!confirmDeleteAll ? (
            <button
              type="button"
              disabled={deletingAll}
              onClick={() => setConfirmDeleteAll(true)}
              className="btn btn-danger-text w-full"
            >
              <Trash2 className="h-5 w-5" aria-hidden="true" />
              ลบข้อมูลทั้งหมด
            </button>
          ) : (
            <div role="group" aria-label="ยืนยันลบข้อมูลทั้งหมด" className="rounded-2xl bg-[var(--expense-tint)] p-4">
              <p className="text-[15px] font-semibold text-[var(--expense-ink)]">ลบรายการทั้งหมดไหม</p>
              <p className="mt-0.5 text-[15px]">รายการของทุกเดือนจะถูกลบและกู้คืนไม่ได้</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  autoFocus
                  disabled={deletingAll}
                  onClick={() => setConfirmDeleteAll(false)}
                  className="btn bg-[var(--bg-surface)]"
                >
                  ไม่ลบ
                </button>
                <button
                  type="button"
                  disabled={deletingAll}
                  onClick={() => {
                    void onDeleteAllTransactions().then(() => {
                      setConfirmDeleteAll(false);
                      onClose();
                    });
                  }}
                  className="btn btn-danger"
                >
                  {deletingAll ? "กำลังลบ" : "ลบทั้งหมด"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
