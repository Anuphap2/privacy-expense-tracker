import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import {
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
  buildFileFingerprint,
  createFolderObserver,
  diffFallbackDirectorySelection,
  getLatestImagesFromFolder,
  listImagesInDirectory,
  loadWatchedFolders,
  pickSlipFolder,
  queryFolderPermission,
  removeWatchedFolder,
  requestFolderPermission,
  saveWatchedFolder,
  scanFolderForNewImages,
  supportsDirectoryPicker,
  supportsFileSystemObserver,
  type FileSystemObserverLike,
  type FolderImportMode,
  type FolderPermissionState,
  type WatchedFolderRecord,
} from "../lib/folderWatcher";
import type { ToastVariant } from "./ToastContainer";

const BANK_FOLDER_PRESETS = ["Krungthai NEXT", "K-PLUS", "SCB", "กรุงเทพ"] as const;
const POLL_INTERVAL_MS = 5000;

const IMPORT_MODE_OPTIONS: Array<{ value: FolderImportMode; label: string }> = [
  { value: "latest5", label: "อ่านล่าสุด 5 ใบ + ดักจับใหม่" },
  { value: "all", label: "อ่านทั้งหมด + ดักจับใหม่" },
  { value: "newOnly", label: "ดักจับเฉพาะรูปใหม่หลังจากนี้" },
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
  const [labelInput, setLabelInput] = useState("");
  const [importMode, setImportMode] = useState<FolderImportMode>("latest5");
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

  // Load persisted folder handles from IndexedDB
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
        const { newFiles, updatedRecord } = await scanFolderForNewImages(target);
        await saveWatchedFolder(updatedRecord);
        setFolders((prev) =>
          prev.map((item) => (item.id === folderId ? updatedRecord : item))
        );

        if (newFiles.length > 0) {
          if (updatedRecord.autoOcr) {
            onNotify(
              "info",
              `พบสลิปใหม่ ${newFiles.length} รูปใน "${updatedRecord.label}"`,
              "กำลังส่งเข้า OCR บนเครื่องอัตโนมัติ"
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
                  files: [...existing, ...newFiles],
                },
              };
            });
            onNotify(
              "info",
              `พบสลิปใหม่ ${newFiles.length} รูปใน "${updatedRecord.label}"`,
              "กดปุ่ม ส่งเข้า OCR ตอนนี้ เพื่อตรวจสอบรายการ"
            );
          }
        } else if (!options?.silentIfEmpty) {
          onNotify(
            "info",
            `ไม่พบรูปใหม่ใน "${updatedRecord.label}"`,
            `พบไฟล์รูปทั้งหมด ${updatedRecord.lastKnownCount} รูป (รวมโฟลเดอร์ย่อย)`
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

  // Smart polling + focus/visibility re-scan
  useEffect(() => {
    if (!fsApiSupported) return;

    const hasActiveWatchers = folders.some(
      (folder) => folder.autoWatch && permissions[folder.id] === "granted"
    );
    if (!hasActiveWatchers) return;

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

    const intervalId = window.setInterval(scanAllActive, POLL_INTERVAL_MS);
    window.addEventListener("focus", scanAllActive);
    document.addEventListener("visibilitychange", scanAllActive);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", scanAllActive);
      document.removeEventListener("visibilitychange", scanAllActive);
    };
  }, [folders, permissions, fsApiSupported, runFolderScan]);

  async function handleAddFolder() {
    try {
      const handle = await pickSlipFolder();
      const scannedImages = await listImagesInDirectory(handle);
      const nowIso = new Date().toISOString();
      const label = labelInput.trim() || handle.name;

      const seenKeys = scannedImages.map((item) => buildFileFingerprint(item));
      const record: WatchedFolderRecord = {
        id: crypto.randomUUID(),
        label,
        folderName: handle.name,
        handle,
        autoWatch: true,
        autoOcr: true,
        seenKeys,
        lastScanAt: nowIso,
        lastKnownCount: scannedImages.length,
        createdAt: nowIso,
      };

      await saveWatchedFolder(record);
      setFolders((prev) => [...prev, record]);
      setPermissions((prev) => ({ ...prev, [record.id]: "granted" }));
      setLabelInput("");

      if (scannedImages.length === 0) {
        onNotify(
          "warning",
          `เพิ่มโฟลเดอร์ "${label}" แล้ว แต่ไม่พบไฟล์รูปข้างใน`,
          "หากมีสลิปใหม่ถูกบันทึกเข้ามาในโฟลเดอร์นี้ ระบบจะดักจับให้อัตโนมัติ"
        );
        return;
      }

      if (importMode === "all") {
        const sorted = [...scannedImages]
          .sort((a, b) => b.lastModified - a.lastModified)
          .map((item) => item.file);
        onNotify(
          "success",
          `เพิ่มโฟลเดอร์ "${label}" แล้ว`,
          `พบสลิป ${sorted.length} รูป กำลังส่งเข้า OCR บนเครื่อง`
        );
        onNewSlipsDetected(sorted, label);
      } else if (importMode === "latest5") {
        const latest = [...scannedImages]
          .sort((a, b) => b.lastModified - a.lastModified)
          .slice(0, 5)
          .map((item) => item.file);
        onNotify(
          "success",
          `เพิ่มโฟลเดอร์ "${label}" แล้ว (พบทั้งหมด ${scannedImages.length} รูป)`,
          `กำลังอ่านสลิปล่าสุด ${latest.length} ใบ และเฝ้าดูรูปใหม่ให้อัตโนมัติ`
        );
        onNewSlipsDetected(latest, label);
      } else {
        onNotify(
          "success",
          `เริ่มเฝ้าดูโฟลเดอร์ "${label}" แล้ว`,
          `ตั้งฐานไฟล์เดิม ${scannedImages.length} รูป ระบบจะดักจับเฉพาะรูปใหม่ที่เพิ่มเข้ามา`
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      onNotify(
        "error",
        "เลือกโฟลเดอร์ไม่สำเร็จ",
        err instanceof Error ? err.message : "เบราว์เซอร์ปฏิเสธการเข้าถึงโฟลเดอร์"
      );
    }
  }

  async function handleGrantPermission(folder: WatchedFolderRecord) {
    const granted = await requestFolderPermission(folder.handle);
    setPermissions((prev) => ({
      ...prev,
      [folder.id]: granted ? "granted" : "denied",
    }));

    if (granted) {
      onNotify("success", `อนุญาตเข้าถึง "${folder.label}" แล้ว`, "กำลังสแกนหารูปสลิปใหม่...");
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

  async function handlePullLatest(folder: WatchedFolderRecord, limit: number) {
    const perm = await queryFolderPermission(folder.handle);
    if (perm !== "granted") {
      const granted = await requestFolderPermission(folder.handle);
      setPermissions((prev) => ({ ...prev, [folder.id]: granted ? "granted" : "denied" }));
      if (!granted) return;
    }

    try {
      const { files, totalImages } = await getLatestImagesFromFolder(folder.handle, limit);
      if (files.length === 0) {
        onNotify(
          "warning",
          `ไม่พบไฟล์รูปภาพใน "${folder.label}"`,
          "ตรวจสอบว่าโฟลเดอร์นี้มีไฟล์สลิป .jpg / .png อยู่จริง"
        );
        return;
      }
      onNotify(
        "info",
        `ดึงสลิปล่าสุด ${files.length} ใบจาก "${folder.label}"`,
        `พบไฟล์รูปทั้งหมดในโฟลเดอร์ ${totalImages} รูป`
      );
      onNewSlipsDetected(files, folder.label);
    } catch (err) {
      onNotify(
        "error",
        "ดึงรูปล่าสุดไม่สำเร็จ",
        err instanceof Error ? err.message : "ไม่สามารถอ่านไฟล์ได้"
      );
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
        "บนมือถือ Android/iOS แนะนำใช้ปุ่ม เลือกรูปสลิป ด้านบนแล้วเลือกหลายรูปจากอัลบั้ม Krungthai NEXT แทน"
      );
      return;
    }

    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
    const rootName = firstRel.split("/")[0] || labelInput.trim() || "folder";
    const { selectedFiles, totalImages } = diffFallbackDirectorySelection(
      files,
      rootName,
      importMode
    );

    if (totalImages === 0) {
      onNotify(
        "warning",
        `ไม่พบไฟล์รูปภาพใน "${rootName}"`,
        `เบราว์เซอร์ส่งมา ${files.length} ไฟล์แต่ไม่พบไฟล์รูปสลิป (.jpg/.png/.webp)`
      );
      return;
    }

    if (selectedFiles.length === 0) {
      onNotify(
        "info",
        `ไม่พบสลิปใหม่ในโฟลเดอร์ "${rootName}"`,
        `พบ ${totalImages} รูปที่เคยอ่านไปแล้ว (เปลี่ยนโหมดเป็น อ่านล่าสุด 5 ใบ หากต้องการดึงมาอ่านใหม่)`
      );
      return;
    }

    onNotify(
      "success",
      `กำลังอ่านสลิป ${selectedFiles.length} รูปจาก "${rootName}"`,
      `พบไฟล์รูปในโฟลเดอร์ทั้งหมด ${totalImages} รูป`
    );
    onNewSlipsDetected(selectedFiles, rootName);
  }

  const activeWatcherCount = folders.filter(
    (folder) => folder.autoWatch && permissions[folder.id] === "granted"
  ).length;

  return (
    <section
      aria-label="ตั้งค่าและเฝ้าดูโฟลเดอร์สลิป"
      className="border border-[#D8D8D2] bg-[#FFFFFF]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8D8D2] px-4 py-3">
        <div className="flex items-center gap-2">
          <FolderSync className="h-4 w-4 text-[#166534]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#141413]">
            เฝ้าดูโฟลเดอร์สลิป (ตรวจจับรูปใหม่อัตโนมัติ)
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
            ? `กำลังเฝ้าดู ${activeWatcherCount} โฟลเดอร์${observerSupported ? " (Real-time)" : " (ทุก 5 วิ)"}`
            : "ยังไม่เปิดเฝ้าดู"}
        </span>
      </div>

      <div className="space-y-4 p-4">
        {/* Add folder form */}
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
                disabled={ocrProcessing}
                onClick={() => void handleAddFolder()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-sm bg-[#166534] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#14532D] disabled:opacity-50"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                เลือกโฟลเดอร์สลิป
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
                  disabled={ocrProcessing}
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
              เมื่อเลือกโฟลเดอร์ให้ทำอย่างไร:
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
          </div>

          {!fsApiSupported && (
            <p className="text-xs leading-relaxed text-[#57564F]">
              หมายเหตุบนมือถือ: Chrome/Safari บนมือถือยังไม่รองรับการเฝ้าดูโฟลเดอร์อัตโนมัติในเบราว์เซอร์
              หากกด เลือกโฟลเดอร์สแกน แล้วมือถือไม่ส่งไฟล์กลับมา ให้กดปุ่ม <strong>เลือกรูปสลิป</strong> ด้านบนแล้วเลือกหลายรูปจากอัลบั้ม Krungthai NEXT หรือแชร์สลิปตรงจากแอพธนาคารเข้า SlipLedger ได้เลยครับ
            </p>
          )}
        </div>

        {/* Watched folders list */}
        {fsApiSupported && (
          <>
            {loadingFolders ? (
              <p className="text-xs text-[#57564F]">กำลังโหลดรายการโฟลเดอร์ที่บันทึกไว้...</p>
            ) : folders.length === 0 ? (
              <p className="text-xs text-[#57564F]">
                ยังไม่มีโฟลเดอร์ที่ตั้งค่าไว้ กดปุ่ม เลือกโฟลเดอร์สลิป เช่น โฟลเดอร์ Krungthai NEXT เพื่ออ่านสลิปข้างในและดักจับรูปใหม่โดยอัตโนมัติ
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
                            พบ {folder.lastKnownCount} รูป (รวมโฟลเดอร์ย่อย) | สแกนล่าสุด{" "}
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
                                disabled={isScanning || ocrProcessing}
                                onClick={() => void runFolderScan(folder.id, { silentIfEmpty: false })}
                                className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEA] disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${isScanning ? "animate-spin" : ""}`}
                                  aria-hidden="true"
                                />
                                สแกนหารูปใหม่
                              </button>

                              <button
                                type="button"
                                disabled={ocrProcessing}
                                onClick={() => void handlePullLatest(folder, 1)}
                                className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEA] disabled:opacity-50"
                              >
                                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                                ดึงล่าสุด 1 ใบ
                              </button>

                              <button
                                type="button"
                                disabled={ocrProcessing}
                                onClick={() => void handlePullLatest(folder, 5)}
                                className="inline-flex h-11 items-center gap-1.5 rounded-sm border border-[#D8D8D2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEA] disabled:opacity-50"
                              >
                                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                                ดึงล่าสุด 5 ใบ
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
