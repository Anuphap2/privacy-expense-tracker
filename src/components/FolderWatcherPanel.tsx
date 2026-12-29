import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  CalendarClock,
  FolderCheck,
  FolderOpen,
  FolderPlus,
  FolderSync,
  ImagePlus,
  LockOpen,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  createFolderObserver,
  listImageEntriesFast,
  loadWatchedFolders,
  MAX_BATCH_OCR_FILES,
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
import type { ToastVariant } from "./ToastContainer";

const BANK_FOLDER_PRESETS = ["Krungthai NEXT", "K-PLUS", "SCB", "กรุงเทพ"] as const;
const POLL_INTERVAL_FAST_MS = 5000;
const POLL_INTERVAL_LARGE_MS = 10000;

const IMPORT_MODE_OPTIONS: Array<{ value: FolderImportMode; label: string; hint: string }> = [
  {
    value: "today",
    label: "เฉพาะสลิปวันนี้ + ดักจับใหม่",
    hint: "คัดเฉพาะสลิปที่บันทึกวันนี้ (สูงสุด 20 ใบ) เหมาะกับโฟลเดอร์ที่มีรูปเก่าหลายพันใบ",
  },
  {
    value: "newOnly",
    label: "ตั้งเป็นฐาน รอจับรูปใหม่ (เร็วสุด)",
    hint: "จำชื่อไฟล์เก่าทั้ง 3,000+ ใบในไม่ถึง 1 วินาที แล้วดักจับเฉพาะรูปใหม่ที่จะเซฟเข้ามาหลังจากนี้",
  },
  {
    value: "latest5",
    label: "อ่านล่าสุด 5 ใบ + ดักจับใหม่",
    hint: "ดึงสลิปล่าสุด 5 ใบในโฟลเดอร์มาอ่านทันที พร้อมเฝ้าดูรูปใหม่",
  },
];

interface FolderWatcherPanelProps {
  ocrProcessing: boolean;
  onNewSlipsDetected: (files: File[], sourceLabel: string) => void;
  onNotify: (variant: ToastVariant, title: string, description?: string) => void;
}

interface PendingFolderBatch {
  folderId: string;
  label: string;
  files: File[];
}

function formatClockTime(iso: string | null): string {
  if (!iso) return "ยังไม่เคยสแกน";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Bangkok",
  }).format(date);
}

export function FolderWatcherPanel({
  ocrProcessing,
  onNewSlipsDetected,
  onNotify,
}: FolderWatcherPanelProps) {
  const [folders, setFolders] = useState<WatchedFolderRecord[]>([]);
  const [permissions, setPermissions] = useState<Record<string, FolderPermissionState>>({});
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<FolderScanProgress | null>(null);
  const [busyPicking, setBusyPicking] = useState(false);
  const [labelInput, setLabelInput] = useState("");
  const [importMode, setImportMode] = useState<FolderImportMode>("today");
  const [pendingBatches, setPendingBatches] = useState<Record<string, PendingFolderBatch>>({});

  const fallbackInputRef = useRef<HTMLInputElement | null>(null);
  const foldersRef = useRef<WatchedFolderRecord[]>([]);
  const permissionsRef = useRef<Record<string, FolderPermissionState>>({});
  const scanningLockRef = useRef<Set<string>>(new Set());
  const ocrProcessingRef = useRef(ocrProcessing);

  foldersRef.current = folders;
  permissionsRef.current = permissions;
  ocrProcessingRef.current = ocrProcessing;

  const fsApiSupported = supportsDirectoryPicker();
  const observerSupported = supportsFileSystemObserver();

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
      if (scanningLockRef.current.has(folderId)) return;
      const target = foldersRef.current.find((item) => item.id === folderId);
      if (!target) return;

      const perm = await queryFolderPermission(target.handle);
      setPermissions((prev) => ({ ...prev, [folderId]: perm }));
      if (perm !== "granted") {
        if (!options?.silentIfEmpty) {
          onNotify(
            "warning",
            `ต้องขอสิทธิ์เข้าถึงโฟลเดอร์ "${target.label}" ก่อน`,
            "กดปุ่ม อนุญาตเข้าถึง เพื่อเริ่มสแกนอีกครั้ง"
          );
        }
        return;
      }

      scanningLockRef.current.add(folderId);
      setScanningId(folderId);

      try {
        const { newFiles, updatedRecord, truncatedCount } = await scanFolderForNewImages(target);
        await saveWatchedFolder(updatedRecord);
        setFolders((prev) =>
          prev.map((item) => (item.id === folderId ? updatedRecord : item))
        );

        if (newFiles.length > 0) {
          const truncateHint =
            truncatedCount > 0
              ? ` (จำกัดสูงสุด ${MAX_BATCH_OCR_FILES} ใบต่อรอบ ข้ามที่เก่ากว่า ${truncatedCount} ใบ)`
              : "";

          if (updatedRecord.autoOcr) {
            onNotify(
              "info",
              `พบสลิปใหม่ ${newFiles.length} รูปใน "${updatedRecord.label}"`,
              `กำลังส่งเข้า OCR บนเครื่องอัตโนมัติ${truncateHint}`
            );
            onNewSlipsDetected(newFiles, updatedRecord.label);
          } else {
            setPendingBatches((prev) => {
              const existing = prev[folderId]?.files ?? [];
              return {
                ...prev,
                [folderId]: {
                  folderId,
                  label: updatedRecord.label,
                  files: [...existing, ...newFiles].slice(-MAX_BATCH_OCR_FILES),
                },
              };
            });
            onNotify(
              "info",
              `พบสลิปใหม่ ${newFiles.length} รูปใน "${updatedRecord.label}"`,
              `กดปุ่ม ส่งเข้า OCR ตอนนี้ เพื่อตรวจสอบรายการ${truncateHint}`
            );
          }
        } else if (!options?.silentIfEmpty) {
          onNotify(
            "info",
            `ไม่พบรูปใหม่ใน "${updatedRecord.label}"`,
            `ตรวจรายชื่อครบ ${updatedRecord.lastKnownCount.toLocaleString("th-TH")} รูปแล้ว`
          );
        }
      } catch (err) {
        if (!options?.silentIfEmpty) {
          onNotify(
            "error",
            `สแกนโฟลเดอร์ "${target.label}" ไม่สำเร็จ`,
            err instanceof Error ? err.message : "ไม่สามารถอ่านไฟล์ในโฟลเดอร์นี้ได้"
          );
        }
      } finally {
        scanningLockRef.current.delete(folderId);
        setScanningId((current) => (current === folderId ? null : current));
      }
    },
    [onNewSlipsDetected, onNotify]
  );

  // Real-time FileSystemObserver when supported by Chromium
  useEffect(() => {
    if (!fsApiSupported || !observerSupported) return;

    const activeObservers: FileSystemObserverLike[] = [];
    const timers = new Map<string, number>();

    for (const folder of folders) {
      if (!folder.autoWatch || permissions[folder.id] !== "granted") {
        continue;
      }
      const observer = createFolderObserver(() => {
        const prevTimer = timers.get(folder.id);
        if (prevTimer) window.clearTimeout(prevTimer);
        const timerId = window.setTimeout(() => {
          if (!ocrProcessingRef.current) {
            void runFolderScan(folder.id, { silentIfEmpty: true });
          }
        }, 800);
        timers.set(folder.id, timerId);
      });
      if (observer) {
        void observer.observe(folder.handle, { recursive: true }).catch(() => {
          // Polling fallback below still keeps watching active
        });
        activeObservers.push(observer);
      }
    }

    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      for (const observer of activeObservers) {
        observer.disconnect();
      }
    };
  }, [folders, permissions, fsApiSupported, observerSupported, runFolderScan]);

  // Smart name-only polling (auto-slows to 10s when any watched folder has > 1,000 files)
  useEffect(() => {
    if (!fsApiSupported) return;

    const activeFolders = folders.filter(
      (folder) => folder.autoWatch && permissions[folder.id] === "granted"
    );
    if (activeFolders.length === 0) return;

    const hasLargeFolder = activeFolders.some((f) => f.lastKnownCount > 1000);
    const pollMs = hasLargeFolder ? POLL_INTERVAL_LARGE_MS : POLL_INTERVAL_FAST_MS;

    const scanAllActive = () => {
      if (document.visibilityState !== "visible" || ocrProcessingRef.current) {
        return;
      }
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
      const label = labelInput.trim() || handle.name;

      let allPaths: string[] = [];
      let selectedFiles: File[] = [];
      let totalImages = 0;
      let truncatedCount = 0;
      let scanDurationMs = 0;
      let stattedCount = 0;

      if (importMode === "newOnly") {
        // Ultra-fast name-only baseline: zero getFile() calls even for 3,000+ files
        const t0 = performance.now();
        setScanProgress({ phase: "listing", processed: 0, total: 0 });
        const entries = await listImageEntriesFast(handle, (progress) => setScanProgress(progress));
        allPaths = entries.map((entry) => entry.relativePath);
        totalImages = entries.length;
        scanDurationMs = Math.round(performance.now() - t0);
      } else {
        const result = await pickSlipsFromDirectoryByMode(handle, importMode, (progress) =>
          setScanProgress(progress)
        );
        allPaths = result.allPaths;
        selectedFiles = result.files;
        totalImages = result.totalImages;
        truncatedCount = result.truncatedCount;
        scanDurationMs = result.durationMs;
        stattedCount = result.stattedCount;
      }

      const record: WatchedFolderRecord = {
        id: crypto.randomUUID(),
        label,
        folderName: handle.name,
        handle,
        autoWatch: true,
        autoOcr: true,
        seenPaths: allPaths,
        lastScanAt: nowIso,
        lastKnownCount: totalImages,
        createdAt: nowIso,
      };

      await saveWatchedFolder(record);
      setFolders((prev) => [...prev, record]);
      setPermissions((prev) => ({ ...prev, [record.id]: "granted" }));
      setLabelInput("");

      if (totalImages === 0) {
        onNotify(
          "warning",
          `เพิ่มโฟลเดอร์ "${label}" แล้ว แต่ไม่พบไฟล์รูปข้างใน`,
          "หากมีสลิปใหม่ถูกบันทึกเข้ามา ระบบจะดักจับให้อัตโนมัติ"
        );
        return;
      }

      const scanSecs = (scanDurationMs / 1000).toFixed(2);
      if (importMode === "newOnly") {
        onNotify(
          "success",
          `ตั้งฐาน "${label}" เสร็จใน ${scanSecs} วิ (${totalImages.toLocaleString("th-TH")} รูป)`,
          "ระบบจะเฝ้าดูเฉพาะรูปสลิปใหม่ที่เพิ่มเข้ามาหลังจากนี้แบบทันที"
        );
        return;
      }

      if (selectedFiles.length === 0) {
        onNotify(
          "info",
          `เพิ่ม "${label}" แล้วใน ${scanSecs} วิ (${totalImages.toLocaleString("th-TH")} รูป)`,
          "ยังไม่มีสลิปที่บันทึกวันนี้ ระบบเปิดเฝ้าดูรูปใหม่ให้แล้ว (หรือกด ดึงล่าสุด 1 ใบ เพื่อทดสอบ)"
        );
        return;
      }

      const truncateHint =
        truncatedCount > 0 ? ` (จำกัด ${MAX_BATCH_OCR_FILES} ใบล่าสุดต่อรอบ)` : "";
      onNotify(
        "success",
        `สแกน "${label}" เสร็จใน ${scanSecs} วิ (ตรวจ ${stattedCount}/${totalImages.toLocaleString("th-TH")} รูป)`,
        `กำลังอ่าน ${selectedFiles.length} ใบล่าสุด${truncateHint} และเฝ้าดูรูปใหม่ให้แล้ว`
      );
      onNewSlipsDetected(selectedFiles, label);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      onNotify(
        "error",
        "เลือกโฟลเดอร์ไม่สำเร็จ",
        err instanceof Error ? err.message : "เบราว์เซอร์ปฏิเสธการเข้าถึงโฟลเดอร์"
      );
    } finally {
      setBusyPicking(false);
      setScanProgress(null);
    }
  }

  async function handleGrantPermission(folder: WatchedFolderRecord) {
    const granted = await requestFolderPermission(folder.handle);
    setPermissions((prev) => ({
      ...prev,
      [folder.id]: granted ? "granted" : "denied",
    }));

    if (granted) {
      onNotify("success", `อนุญาตเข้าถึง "${folder.label}" แล้ว`, "กำลังตรวจหารูปสลิปใหม่...");
      await runFolderScan(folder.id, { silentIfEmpty: false });
    } else {
      onNotify("warning", `ไม่ได้รับสิทธิ์เข้าถึง "${folder.label}"`);
    }
  }

  async function handleToggleFlag(
    folder: WatchedFolderRecord,
    field: "autoWatch" | "autoOcr"
  ) {
    const updated: WatchedFolderRecord = {
      ...folder,
      [field]: !folder[field],
    };
    await saveWatchedFolder(updated);
    setFolders((prev) => prev.map((item) => (item.id === folder.id ? updated : item)));
  }

  async function handlePullByMode(
    folder: WatchedFolderRecord,
    mode: "today" | "latest1"
  ) {
    const perm = await queryFolderPermission(folder.handle);
    if (perm !== "granted") {
      const granted = await requestFolderPermission(folder.handle);
      setPermissions((prev) => ({ ...prev, [folder.id]: granted ? "granted" : "denied" }));
      if (!granted) return;
    }

    setBusyPicking(true);
    setScanProgress({ phase: "listing", processed: 0, total: 0 });
    try {
      const { files, totalImages } = await pickSlipsFromDirectoryByMode(
        folder.handle,
        mode,
        (progress) => setScanProgress(progress)
      );
      if (files.length === 0) {
        onNotify(
          "info",
          mode === "today"
            ? `ยังไม่พบสลิปของวันนี้ใน "${folder.label}"`
            : `ไม่พบไฟล์รูปภาพใน "${folder.label}"`,
          `จำนวนรูปทั้งหมดในโฟลเดอร์ ${totalImages.toLocaleString("th-TH")} รูป`
        );
        return;
      }
      onNotify(
        "info",
        mode === "today"
          ? `ดึงสลิปวันนี้ ${files.length} ใบจาก "${folder.label}"`
          : `ดึงสลิปล่าสุด 1 ใบจาก "${folder.label}"`,
        files[0].name
      );
      onNewSlipsDetected(files, folder.label);
    } catch (err) {
      onNotify(
        "error",
        "ดึงรูปจากโฟลเดอร์ไม่สำเร็จ",
        err instanceof Error ? err.message : "ไม่สามารถอ่านไฟล์ได้"
      );
    } finally {
      setBusyPicking(false);
      setScanProgress(null);
    }
  }

  async function handleDeleteFolder(folder: WatchedFolderRecord) {
    await removeWatchedFolder(folder.id);
    setFolders((prev) => prev.filter((item) => item.id !== folder.id));
    setPendingBatches((prev) => {
      const next = { ...prev };
      delete next[folder.id];
      return next;
    });
    onNotify("info", `หยุดเฝ้าดูโฟลเดอร์ "${folder.label}" แล้ว`, "ไฟล์ในเครื่องไม่ได้ถูกลบ");
  }

  function handleProcessPending(folderId: string) {
    const batch = pendingBatches[folderId];
    if (!batch || batch.files.length === 0) return;
    setPendingBatches((prev) => {
      const next = { ...prev };
      delete next[folderId];
      return next;
    });
    onNewSlipsDetected(batch.files, batch.label);
  }

  function handleFallbackFolderPick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) {
      onNotify(
        "warning",
        "เบราว์เซอร์ไม่ได้ส่งไฟล์ในโฟลเดอร์กลับมา",
        "บนมือถือที่มีสลิป 3,000+ รูป แนะนำใช้ปุ่ม เลือกรูปสลิป ด้านบนแล้วเลือกเฉพาะรูปวันนี้ หรือแชร์ตรงจากแอพ Krungthai NEXT เข้า SlipLedger จะเร็วที่สุด"
      );
      return;
    }

    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
    const rootName = firstRel.split("/")[0] || labelInput.trim() || "folder";
    const { selectedFiles, totalImages, truncatedCount } = selectFromFallbackDirectory(
      files,
      rootName,
      importMode
    );

    if (totalImages === 0) {
      onNotify(
        "warning",
        `ไม่พบไฟล์รูปภาพใน "${rootName}"`,
        `เบราว์เซอร์ส่งมา ${files.length.toLocaleString("th-TH")} ไฟล์แต่ไม่พบไฟล์รูปสลิป (.jpg/.png/.webp)`
      );
      return;
    }

    if (selectedFiles.length === 0) {
      onNotify(
        "info",
        importMode === "today"
          ? `ไม่พบสลิปที่บันทึกวันนี้ใน "${rootName}"`
          : `ตั้งฐานโฟลเดอร์ "${rootName}" แล้ว (${totalImages.toLocaleString("th-TH")} รูป)`,
        "หากต้องการอ่านรูปเก่าล่าสุด ให้สลับโหมดเป็น อ่านล่าสุด 5 ใบ"
      );
      return;
    }

    const truncateHint =
      truncatedCount > 0 ? ` (จำกัดสูงสุด ${MAX_BATCH_OCR_FILES} ใบล่าสุดต่อรอบ)` : "";
    onNotify(
      "success",
      `คัดสลิปได้ ${selectedFiles.length} รูปจาก "${rootName}"`,
      `กรองจากทั้งหมด ${totalImages.toLocaleString("th-TH")} รูป${truncateHint}`
    );
    onNewSlipsDetected(selectedFiles, rootName);
  }

  const activeWatcherCount = folders.filter(
    (folder) => folder.autoWatch && permissions[folder.id] === "granted"
  ).length;
  const activeOptionHint =
    IMPORT_MODE_OPTIONS.find((opt) => opt.value === importMode)?.hint ?? "";

  return (
    <section
      aria-label="ตั้งค่าและเฝ้าดูโฟลเดอร์สลิป"
      className="border border-[#D8D8D2] bg-[#FFFFFF]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8D8D2] px-4 py-3">
        <div className="flex items-center gap-2">
          <FolderSync className="h-4 w-4 text-[#166534]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#141413]">
            เฝ้าดูโฟลเดอร์สลิป (รองรับโฟลเดอร์ 3,000+ รูป)
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-xs font-medium ${
            activeWatcherCount > 0
              ? "border-[#166534]/40 bg-[#ECFDF3] text-[#14532D]"
              : "border-[#D8D8D2] bg-[#F7F7F5] text-[#57564F]"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              activeWatcherCount > 0 ? "bg-[#166534]" : "bg-[#8A8980]"
            }`}
            aria-hidden="true"
          />
          {activeWatcherCount > 0
            ? `กำลังเฝ้าดู ${activeWatcherCount} โฟลเดอร์${observerSupported ? " (Real-time)" : " (สแกนชื่อไฟล์อัตโนมัติ)"}`
            : "ยังไม่เปิดเฝ้าดู"}
        </span>
      </div>

      <div className="space-y-4 p-4">
        <div className="space-y-3 border border-[#D8D8D2] bg-[#F7F7F5] p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[#57564F]">ชื่อเรียกโฟลเดอร์ด่วน:</span>
            {BANK_FOLDER_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setLabelInput(preset)}
                className={`h-9 rounded-sm border px-2.5 text-xs font-medium ${
                  labelInput === preset
                    ? "border-[#141413] bg-[#141413] text-[#FFFFFF]"
                    : "border-[#D8D8D2] bg-[#FFFFFF] text-[#141413] hover:bg-[#EFEFEA]"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="ตั้งชื่อโฟลเดอร์ เช่น Krungthai NEXT (ไม่กรอกจะใช้ชื่อโฟลเดอร์จริง)"
              aria-label="ชื่อเรียกโฟลเดอร์สลิป"
              className="h-11 flex-1 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-sm text-[#141413] placeholder:text-[#8A8980] focus:border-[#166534] focus:outline-none"
            />

            {fsApiSupported ? (
              <button
                type="button"
                disabled={ocrProcessing || busyPicking}
                onClick={() => void handleAddFolder()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-sm bg-[#166534] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] disabled:opacity-50"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                {busyPicking ? "กำลังสแกนโฟลเดอร์..." : "เลือกโฟลเดอร์สลิป"}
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
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-sm bg-[#166534] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] disabled:opacity-50"
                >
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                  เลือกโฟลเดอร์สแกน
                </button>
              </>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#57564F]">
              โหมดคัดกรองไฟล์ (ปลอดภัยสำหรับโฟลเดอร์ที่มีหลายพันรูป):
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="โหมดการอ่านเมื่อเลือกโฟลเดอร์">
              {IMPORT_MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setImportMode(option.value)}
                  aria-pressed={importMode === option.value}
                  className={`h-10 rounded-sm border px-2.5 text-xs font-medium ${
                    importMode === option.value
                      ? "border-[#166534] bg-[#ECFDF3] text-[#14532D]"
                      : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F] hover:bg-[#EFEFEA]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-[#57564F]">{activeOptionHint}</p>
          </div>

          {scanProgress && (
            <div className="border border-[#166534]/40 bg-[#FFFFFF] p-2.5" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#141413]">
                  {scanProgress.phase === "listing"
                    ? `กำลังรวบรวมรายชื่อรูปในโฟลเดอร์... (${scanProgress.processed.toLocaleString("th-TH")} รูป)`
                    : `กำลังเช็กวันที่ไฟล์... ${scanProgress.processed.toLocaleString("th-TH")} / ${scanProgress.total.toLocaleString("th-TH")} รูป`}
                </span>
                {scanProgress.phase === "checking_dates" && scanProgress.total > 0 && (
                  <span className="font-mono font-semibold text-[#166534]">
                    {Math.round((scanProgress.processed / scanProgress.total) * 100)}%
                  </span>
                )}
              </div>
              {scanProgress.phase === "checking_dates" && scanProgress.total > 0 && (
                <div className="mt-1.5 h-1.5 w-full bg-[#D8D8D2]">
                  <div
                    className="h-full bg-[#166534] transition-[width] duration-150"
                    style={{
                      width: `${Math.min(100, Math.round((scanProgress.processed / scanProgress.total) * 100))}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {!fsApiSupported && (
            <p className="border-t border-[#D8D8D2] pt-2 text-xs leading-relaxed text-[#57564F]">
              <strong>คำแนะนำสำหรับมือถือที่มีสลิป 3,000+ รูป:</strong> เบราว์เซอร์บนมือถือมักโหลดโฟลเดอร์ทั้งก้อนช้า
              วิธีที่เร็วที่สุดบนมือถือคือ <strong>ติดตั้งแอพลงหน้าจอโฮม (Add to Home screen)</strong> แล้วกด{" "}
              <strong>แชร์สลิปตรงจากแอพ Krungthai NEXT ส่งเข้า SlipLedger</strong> ทันทีหลังโอน หรือใช้ปุ่ม{" "}
              <strong>เลือกรูปสลิป</strong> ด้านบนเลือกเฉพาะรูปของวันนี้ครับ
            </p>
          )}
        </div>

        {fsApiSupported && (
          <>
            {loadingFolders ? (
              <p className="text-xs text-[#57564F]">กำลังโหลดรายการโฟลเดอร์ที่บันทึกไว้...</p>
            ) : folders.length === 0 ? (
              <p className="text-xs text-[#57564F]">
                ยังไม่มีโฟลเดอร์ที่ตั้งค่าไว้ ถ้าโฟลเดอร์ Krungthai NEXT มีรูปเก่า 3,000+ รูป แนะนำเลือกโหมด{" "}
                <strong>ตั้งเป็นฐาน รอจับรูปใหม่ (เร็วสุด)</strong> หรือ{" "}
                <strong>เฉพาะสลิปวันนี้</strong> แล้วกดเลือกโฟลเดอร์ครับ
              </p>
            ) : (
              <ul className="divide-y divide-[#D8D8D2] border border-[#D8D8D2]">
                {folders.map((folder) => {
                  const perm = permissions[folder.id] ?? "prompt";
                  const isScanning = scanningId === folder.id;
                  const pending = pendingBatches[folder.id];

                  return (
                    <li key={folder.id} className="space-y-2.5 p-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <FolderCheck
                              className={`h-4 w-4 shrink-0 ${
                                perm === "granted" && folder.autoWatch
                                  ? "text-[#166534]"
                                  : "text-[#57564F]"
                              }`}
                              aria-hidden="true"
                            />
                            <span className="text-sm font-semibold text-[#141413]">
                              {folder.label}
                            </span>
                            <span className="font-mono text-xs text-[#57564F]">
                              /{folder.folderName}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-xs text-[#57564F]">
                            จำฐานไว้ {folder.lastKnownCount.toLocaleString("th-TH")} รูป | สแกนล่าสุด{" "}
                            {formatClockTime(folder.lastScanAt)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {perm !== "granted" ? (
                            <button
                              type="button"
                              onClick={() => void handleGrantPermission(folder)}
                              className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D97706] bg-[#FFFBEB] px-3 text-xs font-semibold text-[#92400E] hover:bg-[#FEF3C7]"
                            >
                              <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              อนุญาตเข้าถึง
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleFlag(folder, "autoWatch")}
                                aria-pressed={folder.autoWatch}
                                className={`inline-flex h-11 items-center gap-1.5 rounded-sm border px-3 text-xs font-semibold ${
                                  folder.autoWatch
                                    ? "border-[#166534] bg-[#ECFDF3] text-[#14532D]"
                                    : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F]"
                                }`}
                              >
                                {folder.autoWatch ? (
                                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {folder.autoWatch ? "กำลังเฝ้าดู" : "หยุดเฝ้าดู"}
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleToggleFlag(folder, "autoOcr")}
                                aria-pressed={folder.autoOcr}
                                className={`inline-flex h-11 items-center rounded-sm border px-3 text-xs font-medium ${
                                  folder.autoOcr
                                    ? "border-[#141413] bg-[#141413] text-[#FFFFFF]"
                                    : "border-[#D8D8D2] bg-[#FFFFFF] text-[#57564F]"
                                }`}
                              >
                                {folder.autoOcr ? "OCR อัตโนมัติ: เปิด" : "OCR อัตโนมัติ: แจ้งเตือนก่อน"}
                              </button>

                              <button
                                type="button"
                                disabled={isScanning || ocrProcessing || busyPicking}
                                onClick={() => void runFolderScan(folder.id, { silentIfEmpty: false })}
                                className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEA] disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${isScanning ? "animate-spin" : ""}`}
                                  aria-hidden="true"
                                />
                                เช็กรูปใหม่
                              </button>

                              <button
                                type="button"
                                disabled={ocrProcessing || busyPicking}
                                onClick={() => void handlePullByMode(folder, "today")}
                                className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEA] disabled:opacity-50"
                              >
                                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                                ดึงสลิปวันนี้
                              </button>

                              <button
                                type="button"
                                disabled={ocrProcessing || busyPicking}
                                onClick={() => void handlePullByMode(folder, "latest1")}
                                className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEA] disabled:opacity-50"
                              >
                                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                                ดึงล่าสุด 1 ใบ
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleDeleteFolder(folder)}
                            aria-label={`ลบโฟลเดอร์ ${folder.label} ออกจากการเฝ้าดู`}
                            className="flex h-11 w-11 items-center justify-center rounded-sm border border-[#D8D8D2] text-[#991B1B] hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {pending && pending.files.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border border-[#166534] bg-[#ECFDF3] px-3 py-2 text-xs text-[#14532D]">
                          <span className="font-semibold">
                            พบสลิปใหม่รอการอ่าน {pending.files.length} รูป
                          </span>
                          <button
                            type="button"
                            disabled={ocrProcessing}
                            onClick={() => handleProcessPending(folder.id)}
                            className="h-9 rounded-sm bg-[#166534] px-3 text-xs font-semibold text-[#FFFFFF] hover:bg-[#14532D] disabled:opacity-50"
                          >
                            ส่งเข้า OCR ตอนนี้
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
