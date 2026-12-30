import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  LockOpen,
  LogOut,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Sun,
  Trash2,
} from "lucide-react";
import type { ThemeMode } from "../lib/theme";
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
  getCurrentMonthValue,
  shiftMonthValue,
} from "../lib/format";
import { Modal } from "./Modal";
import type { ToastVariant } from "./ToastContainer";

const POLL_INTERVAL_FAST_MS = 4000;
const POLL_INTERVAL_LARGE_MS = 8000;

export interface PendingPermissionFolder {
  id: string;
  label: string;
}

interface FolderWatcherModalProps {
  open: boolean;
  onClose: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onLogout: () => void;
  ocrProcessing: boolean;
  autoSave: boolean;
  onToggleAutoSave: () => void;
  onActiveCountChange: (count: number) => void;
  onPendingPermissionChange: (folders: PendingPermissionFolder[]) => void;
  reconnectTrigger: number;
  onNewSlipsDetected: (files: File[], sourceLabel: string) => void;
  onNotify: (variant: ToastVariant, title: string, description?: string) => void;
}

export function FolderWatcherPanel({
  open,
  onClose,
  theme,
  onToggleTheme,
  onLogout,
  ocrProcessing,
  autoSave,
  onToggleAutoSave,
  onActiveCountChange,
  onPendingPermissionChange,
  reconnectTrigger,
  onNewSlipsDetected,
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
        "มือถือไม่ส่งไฟล์จากโฟลเดอร์กลับมา",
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
    <Modal open={open} title="ตั้งค่า & โฟลเดอร์สลิป" onClose={onClose}>
      <div className="space-y-5">
        {/* Theme + Auto-save quick settings */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-canvas)] px-3.5 py-2.5">
            <div>
              <p className="text-sm font-semibold text-[var(--text-ink)]">โหมดสีหน้าจอ</p>
              <p className="text-xs text-[var(--text-muted)]">
                {theme === "dark" ? "กำลังใช้ธีมมืด" : "กำลังใช้ธีมสว่าง"}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-4 w-4" aria-hidden="true" />
                  ธีมสว่าง
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  ธีมมืด
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-canvas)] px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold text-[var(--text-ink)]">บันทึกอัตโนมัติหลังอ่านสลิป</p>
              <p className="text-xs text-[var(--text-muted)]">อ่านเสร็จแล้วลงรายการทันที ข้ามสลิปซ้ำให้เอง</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoSave}
              onClick={onToggleAutoSave}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors ${
                autoSave ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"
              }`}
            >
              <span className="sr-only">สลับการบันทึกอัตโนมัติ</span>
              <span
                className={`inline-block h-6 w-6 rounded-full bg-[#FFFFFF] transition-transform ${
                  autoSave ? "translate-x-7" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Add folder & start range */}
        <div className="space-y-3">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--text-muted)]">เริ่มอ่านสลิปตั้งแต่</p>
            <div
              className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-canvas)] p-1"
              role="group"
              aria-label="ช่วงเวลาเริ่มอ่านสลิป"
            >
              <button
                type="button"
                onClick={() => setImportMode("sinceMonth")}
                aria-pressed={importMode === "sinceMonth"}
                className={`h-11 rounded-lg text-xs font-semibold transition-colors ${
                  importMode === "sinceMonth"
                    ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                }`}
              >
                เลือกเดือน
              </button>
              <button
                type="button"
                onClick={() => setImportMode("today")}
                aria-pressed={importMode === "today"}
                className={`h-11 rounded-lg text-xs font-semibold transition-colors ${
                  importMode === "today"
                    ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                }`}
              >
                วันนี้
              </button>
              <button
                type="button"
                onClick={() => setImportMode("newOnly")}
                aria-pressed={importMode === "newOnly"}
                className={`h-11 rounded-lg text-xs font-semibold transition-colors ${
                  importMode === "newOnly"
                    ? "bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                }`}
              >
                เฉพาะรูปใหม่
              </button>
            </div>

            {importMode === "sinceMonth" && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <div className="flex items-center justify-between px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => setSinceMonth((prev) => shiftMonthValue(prev, -1))}
                    aria-label="ย้อนไปเดือนก่อนหน้า"
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="text-sm font-semibold text-[var(--text-ink)]">
                    ตั้งแต่ {formatMonthLabel(sinceMonth)}
                  </span>
                  <button
                    type="button"
                    disabled={sinceMonth >= currentMonth}
                    onClick={() =>
                      setSinceMonth((prev) =>
                        prev < currentMonth ? shiftMonthValue(prev, 1) : prev
                      )
                    }
                    aria-label="เลื่อนไปเดือนถัดไป"
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1 border-t border-[var(--border-subtle)] p-1.5">
                  {[
                    { label: "เดือนนี้", value: currentMonth },
                    { label: "เดือนที่แล้ว", value: prevMonth },
                    { label: "3 เดือนนี้", value: threeMonthsAgo },
                  ].map((preset) => {
                    const active = sinceMonth === preset.value;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setSinceMonth(preset.value)}
                        aria-pressed={active}
                        className={`h-11 rounded-lg text-xs font-medium transition-colors ${
                          active
                            ? "bg-[var(--accent-tint)] font-semibold text-[var(--accent-ink)]"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-xs text-[var(--text-muted)]">
              {importMode === "sinceMonth"
                ? `ข้ามรูปเก่าก่อน ${shortSinceLabel} ให้ทันที ไม่ต้องเสียเวลาอ่านทั้งโฟลเดอร์`
                : importMode === "today"
                  ? "อ่านเฉพาะสลิปที่บันทึกวันนี้ แล้วเฝ้าดูรูปใหม่ต่อให้อัตโนมัติ"
                  : "ข้ามรูปเก่าทั้งหมด รออ่านเฉพาะสลิปใหม่ที่เข้ามาหลังจากนี้"}
            </p>
          </div>

          {fsApiSupported ? (
            <button
              type="button"
              disabled={ocrProcessing || busyPicking}
              onClick={() => void handleAddFolder()}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              {busyPicking
                ? "กำลังสแกนโฟลเดอร์..."
                : importMode === "sinceMonth"
                  ? `เลือกโฟลเดอร์ (ตั้งแต่ ${shortSinceLabel})`
                  : importMode === "today"
                    ? "เลือกโฟลเดอร์ (อ่านสลิปวันนี้)"
                    : "เลือกโฟลเดอร์ (รอจับรูปใหม่)"}
            </button>
          ) : (
            <>
              <input
                ref={fallbackInputRef}
                type="file"
                multiple
                webkitdirectory=""
                onChange={handleFallbackFolderPick}
                className="sr-only"
              />
              <button
                type="button"
                disabled={ocrProcessing || busyPicking}
                onClick={() => fallbackInputRef.current?.click()}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                {importMode === "sinceMonth"
                  ? `เลือกโฟลเดอร์ (ตั้งแต่ ${shortSinceLabel})`
                  : "เลือกโฟลเดอร์สลิป"}
              </button>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                เบราว์เซอร์บนมือถือไม่อนุญาตให้เว็บเฝ้าดูโฟลเดอร์อัตโนมัติ (เลือกได้ทีละครั้ง) แนะนำติดตั้ง DogSearch ลงหน้าจอโฮม แล้วกดแชร์สลิปจากแอพธนาคารส่งเข้าได้เลย
              </p>
            </>
          )}

          {scanProgress && (
            <p className="text-xs text-[var(--accent-text)]" aria-live="polite">
              {scanProgress.phase === "listing"
                ? `กำลังตรวจรายชื่อไฟล์ (${scanProgress.processed.toLocaleString("th-TH")} รูป)...`
                : `กำลังคัดสลิป (${scanProgress.processed}/${scanProgress.total})...`}
            </p>
          )}
        </div>

        {/* Saved folders list */}
        {fsApiSupported && !loadingFolders && folders.length > 0 && (
          <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">โฟลเดอร์ที่เฝ้าดูอยู่</p>
            <ul className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)]">
              {folders.map((folder) => {
                const perm = permissions[folder.id] ?? "prompt";
                const isScanning = scanningId === folder.id;

                return (
                  <li key={folder.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--text-ink)]">{folder.label}</p>
                      <p className="tabular-nums text-xs text-[var(--text-muted)]">
                        {folder.lastKnownCount.toLocaleString("th-TH")} รูป
                        {perm === "granted" && folder.autoWatch ? " (กำลังเฝ้าดู)" : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      {perm !== "granted" ? (
                        <button
                          type="button"
                          onClick={() => void handleGrantPermission(folder)}
                          className="inline-flex h-11 items-center gap-1 rounded-xl bg-[var(--warn-tint)] px-3 text-xs font-semibold text-[var(--warn)]"
                        >
                          <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          อนุญาต
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={ocrProcessing || busyPicking}
                            onClick={() => void handlePullRange(folder)}
                            aria-label={
                              importMode === "today"
                                ? `ดึงสลิปวันนี้จาก ${folder.label}`
                                : `ดึงสลิปตั้งแต่ ${shortSinceLabel} จาก ${folder.label}`
                            }
                            className="inline-flex h-11 items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                          >
                            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                            {importMode === "today" ? "วันนี้" : `ตั้งแต่ ${shortSinceLabel}`}
                          </button>
                          <button
                            type="button"
                            disabled={isScanning || ocrProcessing}
                            onClick={() => void runFolderScan(folder.id, { silentIfEmpty: false })}
                            aria-label={`เช็กรูปใหม่ใน ${folder.label}`}
                            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-4 w-4 ${isScanning ? "animate-spin" : ""}`}
                              aria-hidden="true"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleWatch(folder)}
                            aria-label={folder.autoWatch ? "หยุดเฝ้าดูชั่วคราว" : "เปิดเฝ้าดู"}
                            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-ink)] hover:bg-[var(--bg-hover)]"
                          >
                            {folder.autoWatch ? (
                              <Pause className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Play className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteFolder(folder)}
                        aria-label={`ลบโฟลเดอร์ ${folder.label}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--expense-ink)] hover:bg-[var(--expense-tint)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Logout row cleanly inside settings */}
        <div className="border-t border-[var(--border-hairline)] pt-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--expense-ink)] hover:bg-[var(--expense-tint)]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            ออกจากระบบ
          </button>
        </div>
      </div>
    </Modal>
  );
}
