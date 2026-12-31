import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import {
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderSync,
  ImagePlus,
  LogOut,
  Moon,
  PencilLine,
  ReceiptText,
  RefreshCw,
  Settings,
  Sun,
} from "lucide-react";
import {
  ApiError,
  createTransaction,
  deleteAllTransactions,
  deleteTransaction,
  fetchAnalytics,
  fetchAuthStatus,
  fetchDailyBudget,
  fetchTransactions,
  logoutSession,
  updateBudgetSettings,
  updateTransaction,
} from "./lib/api";
import { clearRememberedCategories, lookupRememberedCategory } from "./lib/categoryMemory";
import { downloadTransactionsCsv } from "./lib/csvExport";
import {
  formatBaht,
  formatBahtShort,
  formatCount,
  formatMonthLabel,
  getAvatarInitial,
  getCurrentMonthValue,
  getMonthOfIsoDate,
  shiftMonthValue,
} from "./lib/format";
import { getNativeApp, onNativeThemeChange } from "./lib/nativeApp";
import { consumeSharedSlipsFromCache } from "./lib/shareTarget";
import { isSupportedSlipImage, normalizeImageFile } from "./lib/folderWatcher";
import { buildAutoTransactionNote, inferCategoryFromSlip } from "./lib/slipParser";
import { openParallelOcrPool, prewarmSlipOcr } from "./lib/slipReader";
import { applyTheme, loadInitialTheme, type ThemeMode } from "./lib/theme";
import { useMediaQuery } from "./lib/useMediaQuery";
import {
  isTransferTransaction,
  isUncategorizedExpense,
  type AnalyticsResponse,
  type AuthProviders,
  type AuthUser,
  type BudgetSettingsUpdate,
  type CreateTransactionInput,
  type DailyBudgetSnapshot,
  type MonthlySummary,
  type Transaction,
  type TransactionsResponse,
  type UpdateTransactionInput,
} from "./types";
import { BalanceHero } from "./components/BalanceHero";
import { CategoryBreakdown } from "./components/CategoryBreakdown";
import { BudgetSheet } from "./components/DailyBudgetCard";
import { DogMascot } from "./components/DogMascot";
import type { PendingPermissionFolder } from "./components/FolderWatcherPanel";
import { LoginScreen } from "./components/LoginScreen";
import type { UndoAssignmentBatch } from "./components/QuickCategorizeModal";
import { QuickEntryModal } from "./components/QuickEntryModal";
import { ToastContainer, type ToastAction, type ToastItem, type ToastVariant } from "./components/ToastContainer";
import { TransactionDetailModal } from "./components/TransactionDetailModal";
import { TransactionList } from "./components/TransactionList";
import type { QueuedSlipItem } from "./components/VerificationForm";

const FolderWatcherPanel = lazy(() =>
  import("./components/FolderWatcherPanel").then((m) => ({ default: m.FolderWatcherPanel }))
);
const QuickCategorizeModal = lazy(() =>
  import("./components/QuickCategorizeModal").then((m) => ({ default: m.QuickCategorizeModal }))
);
const SpendingCharts = lazy(() =>
  import("./components/SpendingCharts").then((m) => ({ default: m.SpendingCharts }))
);
const VerificationForm = lazy(() =>
  import("./components/VerificationForm").then((m) => ({ default: m.VerificationForm }))
);

const AUTO_SAVE_STORAGE_KEY = "slipledger-auto-save-v1";

function loadInitialAutoSave(): boolean {
  try {
    const native = getNativeApp();
    if (native?.getAutoSave) {
      return Boolean(native.getAutoSave());
    }
    const raw = window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY);
    if (raw === "false") return false;
  } catch {
    // default true
  }
  return true;
}

const REFRESH_AFTER_HIDDEN_MS = 60_000;
const SIGNED_IN_STORAGE_KEY = "dogsearch-signed-in-v1";

interface EarlyLoad {
  month: string;
  transactions: Promise<TransactionsResponse>;
  budget: Promise<DailyBudgetSnapshot>;
  analytics: Promise<AnalyticsResponse> | null;
}

/**
 * On a device that was signed in last time, ask for this month's data together with the sign-in check
 * instead of after it. The first screen then appears one round trip sooner.
 */
function startEarlyLoad(): EarlyLoad | null {
  try {
    if (window.localStorage.getItem(SIGNED_IN_STORAGE_KEY) !== "1") return null;
  } catch {
    return null;
  }
  const month = getCurrentMonthValue();
  const isWideDesktop = typeof window !== "undefined" && window.innerWidth >= 1024;
  const load: EarlyLoad = {
    month,
    transactions: fetchTransactions(month),
    budget: fetchDailyBudget(),
    // Mobile opens on the ledger tab; defer the annual analytics query until the user opens Summary.
    analytics: isWideDesktop ? fetchAnalytics(Number.parseInt(month.slice(0, 4), 10), month) : null,
  };
  // The normal load reports any problem
  for (const request of [load.transactions, load.budget, load.analytics]) {
    request?.catch(() => {});
  }
  return load;
}

let earlyLoad = typeof window === "undefined" ? null : startEarlyLoad();

function rememberSignedIn(signedIn: boolean): void {
  try {
    if (signedIn) window.localStorage.setItem(SIGNED_IN_STORAGE_KEY, "1");
    else window.localStorage.removeItem(SIGNED_IN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

const EMPTY_SUMMARY: MonthlySummary = {
  income: 0,
  expense: 0,
  balance: 0,
  count: 0,
};

const EMPTY_PROVIDERS: AuthProviders = {
  google: false,
  account: true,
  guest: true,
  pin: true,
};

export function App() {
  const [authState, setAuthState] = useState<"checking" | "unauthenticated" | "authenticated">(
    "checking"
  );
  const [authConfigured, setAuthConfigured] = useState(true);
  const [authProviders, setAuthProviders] = useState<AuthProviders>(EMPTY_PROVIDERS);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [month, setMonth] = useState<string>(() => getCurrentMonthValue());
  const [analyticsYear, setAnalyticsYear] = useState<number>(() =>
    Number.parseInt(getCurrentMonthValue().slice(0, 4), 10)
  );
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [summary, setSummary] = useState<MonthlySummary>(EMPTY_SUMMARY);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loadingTx, setLoadingTx] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string | null>(null);
  const [dailyBudgetSnapshot, setDailyBudgetSnapshot] = useState<DailyBudgetSnapshot | null>(null);
  const [loadingBudget, setLoadingBudget] = useState(true);
  const [savingBudget, setSavingBudget] = useState(false);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(false);

  const [slipQueue, setSlipQueue] = useState<QueuedSlipItem[]>([]);
  const [autoSave, setAutoSave] = useState<boolean>(() => loadInitialAutoSave());
  const [ocrProcessing, setOcrProcessing] = useState(false);
  const [ocrPercent, setOcrPercent] = useState(0);
  const [ocrStage, setOcrStage] = useState("");
  const [batchStatusText, setBatchStatusText] = useState<string | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [isDraggingPage, setIsDraggingPage] = useState(false);

  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [view, setView] = useState<"home" | "summary">("home");
  const needsAnalytics = isDesktop || view === "summary";
  const needsAnalyticsRef = useRef(needsAnalytics);
  needsAnalyticsRef.current = needsAnalytics;
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [quickCategorizeOpen, setQuickCategorizeOpen] = useState(false);
  const [activeFolderCount, setActiveFolderCount] = useState(0);
  const [pendingFolders, setPendingFolders] = useState<PendingPermissionFolder[]>([]);
  const [folderReconnectTrigger, setFolderReconnectTrigger] = useState(0);

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingTx, setDeletingTx] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const loadRequestRef = useRef(0);
  const budgetRequestRef = useRef(0);
  const analyticsRequestRef = useRef(0);
  /** Months and analytics already seen this session, kept in memory only: financial data is never written to disk here. */
  const monthCacheRef = useRef(new Map<string, TransactionsResponse>());
  const analyticsCacheRef = useRef(new Map<string, AnalyticsResponse>());
  const pendingAssignsRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const slipQueueRef = useRef<QueuedSlipItem[]>([]);
  slipQueueRef.current = slipQueue;
  const ocrCancelRef = useRef(false);
  const slipInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const uncategorizedItems = useMemo(
    () => transactions.filter((tx) => isUncategorizedExpense(tx)),
    [transactions]
  );

  const handleCancelOcr = useCallback(() => {
    ocrCancelRef.current = true;
    setOcrStage("กำลังหยุด");
  }, []);

  const pushToast = useCallback(
    (variant: ToastVariant, title: string, description?: string, action?: ToastAction) => {
      const id = crypto.randomUUID();
      setToasts([{ id, variant, title, description, action }]);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const durationMs = action ? 5500 : variant === "error" || variant === "warning" ? 5000 : 2600;
      toastTimerRef.current = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
        toastTimerRef.current = null;
      }, durationMs);
    },
    []
  );

  const pauseToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const resumeToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) return;
    toastTimerRef.current = window.setTimeout(() => {
      setToasts([]);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const dismissToast = useCallback((id: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const item of slipQueueRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const signOutLocally = useCallback(() => {
    monthCacheRef.current.clear();
    analyticsCacheRef.current.clear();
    earlyLoad = null;
    rememberSignedIn(false);
    setTransactions([]);
    setSummary(EMPTY_SUMMARY);
    setDailyBudgetSnapshot(null);
    setAnalytics(null);
    setAuthUser(null);
    setAuthState("unauthenticated");
  }, []);

  const loadDailyBudget = useCallback(
    async (earlyBudget: Promise<DailyBudgetSnapshot> | null = null) => {
      const requestId = ++budgetRequestRef.current;
      setLoadingBudget(true);
      try {
        const budgetRes = await (earlyBudget ?? fetchDailyBudget());
        if (requestId !== budgetRequestRef.current) return;
        setDailyBudgetSnapshot(budgetRes);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          signOutLocally();
        }
      } finally {
        if (requestId === budgetRequestRef.current) {
          setLoadingBudget(false);
        }
      }
    },
    [signOutLocally]
  );

  const loadAnalytics = useCallback(
    async (
      targetYear: number,
      targetMonth: string,
      options?: { early?: Promise<AnalyticsResponse> | null; force?: boolean }
    ) => {
      const cacheKey = `${targetYear}:${targetMonth}`;
      const cached = options?.force ? undefined : analyticsCacheRef.current.get(cacheKey);
      if (cached) {
        setAnalytics(cached);
        setAnalyticsError(false);
        setLoadingAnalytics(false);
        return;
      }

      const requestId = ++analyticsRequestRef.current;
      setLoadingAnalytics(true);
      setAnalyticsError(false);
      try {
        const analyticsRes = await (options?.early ?? fetchAnalytics(targetYear, targetMonth));
        if (requestId !== analyticsRequestRef.current) return;
        analyticsCacheRef.current.set(cacheKey, analyticsRes);
        setAnalytics(analyticsRes);
        setAnalyticsError(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          signOutLocally();
        } else if (requestId === analyticsRequestRef.current) {
          setAnalytics((shown) =>
            shown?.month === targetMonth && shown.year === targetYear ? shown : null
          );
          setAnalyticsError(true);
        }
      } finally {
        if (requestId === analyticsRequestRef.current) {
          setLoadingAnalytics(false);
        }
      }
    },
    [signOutLocally]
  );

  const showMonth = useCallback((data: TransactionsResponse) => {
    setSummary(data.summary);
    setTransactions(data.transactions);
  }, []);

  // silent: refresh after a save without swapping the list for a loading skeleton
  const loadMonthData = useCallback(
    async (targetMonth: string, silent = false, tellNativeApp = silent) => {
      const requestId = ++loadRequestRef.current;
      const cached = monthCacheRef.current.get(targetMonth);
      if (silent) {
        analyticsCacheRef.current.clear();
      } else {
        if (cached) showMonth(cached);
        setLoadingTx(!cached);
        setRefreshing(true);
        setTxError(null);
      }
      const early = earlyLoad?.month === targetMonth ? earlyLoad : null;
      earlyLoad = null;
      void loadDailyBudget(early?.budget ?? null);
      if (needsAnalyticsRef.current) {
        void loadAnalytics(Number.parseInt(targetMonth.slice(0, 4), 10), targetMonth, {
          early: early?.analytics ?? null,
          force: silent,
        });
      }

      try {
        const data = await (early?.transactions ?? fetchTransactions(targetMonth));
        // A newer request (e.g. the user moved to another month) owns the screen now
        if (requestId !== loadRequestRef.current) return;
        monthCacheRef.current.set(targetMonth, data);
        showMonth(data);
        setTxError(null);
        if (tellNativeApp) {
          getNativeApp()?.notifyDataChanged?.();
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          signOutLocally();
          return;
        }
        if (requestId !== loadRequestRef.current) return;
        const message = err instanceof Error ? err.message : "ลองใหม่อีกครั้ง";
        if (cached || silent) {
          pushToast("error", "อัปเดตรายการไม่ได้", message);
        } else {
          // Do not leave the previous month's total under this month's name
          setSummary(EMPTY_SUMMARY);
          setTransactions([]);
          setTxError(message);
        }
      } finally {
        if (requestId === loadRequestRef.current) {
          setLoadingTx(false);
          setRefreshing(false);
        }
      }
    },
    [loadAnalytics, loadDailyBudget, pushToast, showMonth, signOutLocally]
  );

  const handleSaveBudgetSettings = useCallback(
    async (update: BudgetSettingsUpdate): Promise<boolean> => {
      setSavingBudget(true);
      try {
        const updated = await updateBudgetSettings(update);
        setDailyBudgetSnapshot(updated);
        getNativeApp()?.notifyDataChanged?.();
        let message = "บันทึกงบประมาณแล้ว";
        if ("daily_budget" in update) {
          message =
            update.daily_budget != null
              ? `ตั้งงบวันละ ${formatBaht(update.daily_budget)} แล้ว`
              : "เลิกตั้งงบต่อวันแล้ว";
        } else if ("monthly_budget" in update) {
          message =
            update.monthly_budget != null
              ? `ตั้งงบเดือนละ ${formatBaht(update.monthly_budget)} แล้ว`
              : "เลิกตั้งงบรายเดือนแล้ว";
        } else if ("category_budgets" in update) {
          const count = Object.keys(update.category_budgets ?? {}).length;
          message = count > 0 ? `บันทึกงบรายหมวดแล้ว (${count} หมวด)` : "ล้างงบรายหมวดแล้ว";
        }
        pushToast("success", message);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          signOutLocally();
          return false;
        }
        pushToast("error", "บันทึกงบไม่สำเร็จ", err instanceof Error ? err.message : undefined);
        return false;
      } finally {
        setSavingBudget(false);
      }
    },
    [pushToast, signOutLocally]
  );

  const handleChangeAnalyticsYear = useCallback(
    (nextYear: number) => {
      setAnalyticsYear(nextYear);
      void loadAnalytics(nextYear, month);
    },
    [loadAnalytics, month]
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => onNativeThemeChange(setTheme), []);

  useEffect(() => {
    const onNativeAutoSave = (event: Event) => {
      const enabled = (event as CustomEvent<unknown>).detail;
      if (typeof enabled === "boolean") {
        setAutoSave(enabled);
        try {
          window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, String(enabled));
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("dogsearch:autosave", onNativeAutoSave);
    return () => window.removeEventListener("dogsearch:autosave", onNativeAutoSave);
  }, []);

  // The Android app uploads in the background with this session
  useEffect(() => {
    if (authState === "authenticated") {
      rememberSignedIn(true);
      getNativeApp()?.signedIn();
    }
  }, [authState]);

  // This page draws the bottom bar and the settings button, so the Android app can hide its own bar
  useEffect(() => {
    if (authState !== "checking") getNativeApp()?.webNavReady?.();
  }, [authState]);

  // The Android app calls this after saving in the background, so nothing on screen is lost to a reload
  useEffect(() => {
    if (authState !== "authenticated") return;
    window.__dogsearchRefresh = () => void loadMonthData(month, true, false);
    return () => {
      delete window.__dogsearchRefresh;
    };
  }, [authState, loadMonthData, month]);

  // Coming back to the app after a while: pick up anything saved elsewhere, and today's new budget
  useEffect(() => {
    if (authState !== "authenticated") return;
    let hiddenAt = 0;
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
      } else if (hiddenAt > 0 && Date.now() - hiddenAt > REFRESH_AFTER_HIDDEN_MS) {
        void loadMonthData(month, true, false);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [authState, loadMonthData, month]);

  const handleManualRefresh = useCallback(() => {
    analyticsCacheRef.current.clear();
    getNativeApp()?.refreshSync?.();
    void loadMonthData(month, false);
  }, [loadMonthData, month]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setAuthConfigured(res.configured);
        setAuthProviders(res.providers ?? EMPTY_PROVIDERS);
        setAuthUser(res.user ?? null);
        if (!res.authenticated) earlyLoad = null;
        setAuthState(res.authenticated ? "authenticated" : "unauthenticated");
      })
      .catch(() => {
        if (!active) return;
        earlyLoad = null;
        setAuthState("unauthenticated");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authState !== "authenticated") return;
    setActiveCategoryFilter(null);
    const parsedYear = Number.parseInt(month.slice(0, 4), 10);
    if (Number.isFinite(parsedYear)) {
      setAnalyticsYear(parsedYear);
    }
    void loadMonthData(month);
  }, [authState, month, loadMonthData]);

  // Lazy-load analytics when user opens Summary tab on mobile (or resizes to desktop)
  useEffect(() => {
    if (authState !== "authenticated" || !needsAnalytics) return;
    void loadAnalytics(analyticsYear, month);
  }, [authState, needsAnalytics, analyticsYear, month, loadAnalytics]);

  // Prewarm WebAssembly OCR only on desktop browsers; phones & Android WebView load lazily on demand
  // so they never burn ~150MB RAM or stall typing/animations on startup.
  useEffect(() => {
    if (authState !== "authenticated" || !isDesktop || getNativeApp()) return;
    const timer = window.setTimeout(() => {
      prewarmSlipOcr();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [authState, isDesktop]);

  const handleDeleteAllTransactions = useCallback(async () => {
    setDeletingAll(true);
    try {
      const result = await deleteAllTransactions();
      getNativeApp()?.clearLocalSyncCache?.();
      monthCacheRef.current.clear();
      analyticsCacheRef.current.clear();
      setSelectedTx(null);
      setActiveCategoryFilter(null);
      setTransactions([]);
      setSummary(EMPTY_SUMMARY);
      pushToast(
        "success",
        result.count > 0
          ? `ลบข้อมูลทั้งหมดแล้ว ${formatCount(result.count)} รายการ`
          : "ไม่มีรายการให้ลบแล้ว"
      );
      await loadMonthData(month, true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return;
      }
      pushToast(
        "error",
        "ลบข้อมูลทั้งหมดไม่สำเร็จ",
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDeletingAll(false);
    }
  }, [loadMonthData, month, pushToast, signOutLocally]);

  const handleLogout = useCallback(async () => {
    try {
      await logoutSession();
    } finally {
      clearRememberedCategories();
      signOutLocally();
    }
  }, [signOutLocally]);

  const toggleAutoSave = useCallback(() => {
    setAutoSave((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      getNativeApp()?.setAutoSave?.(next);
      return next;
    });
  }, []);

  const handleFilesSelected = useCallback(
    async (files: File[]) => {
      const images = files
        .filter((file) => isSupportedSlipImage(file))
        .map((file) => normalizeImageFile(file));
      if (images.length === 0) {
        pushToast("warning", "ไม่พบไฟล์รูปภาพ");
        return;
      }

      ocrCancelRef.current = false;
      setOcrProcessing(true);
      setOcrPercent(4);
      setOcrStage("กำลังอ่านสลิป");
      setDuplicateWarning(null);

      let queuedCount = 0;
      let savedCount = 0;
      let savedAmountSum = 0;
      let duplicateCount = 0;
      let completedCount = 0;
      let latestSavedMonth: string | null = null;
      let latestSavedMs = -Infinity;
      let lastSavedLabel: string | null = null;
      let wasCancelled = false;

      const pool = openParallelOcrPool(images.length);
      let nextIndex = 0;

      const processSingleImage = async (index: number) => {
        const file = images[index];
        const previewUrl = URL.createObjectURL(file);

        try {
          const parsed = await pool.readSlip(
            file,
            images.length === 1
              ? ({ percent, stage }) => {
                  setOcrPercent(percent);
                  setOcrStage(stage);
                }
              : undefined
          );

          if (autoSave && parsed.amount !== null && parsed.amount > 0) {
            if (images.length === 1) {
              setOcrStage("กำลังบันทึก");
            }
            const autoNote = buildAutoTransactionNote(
              parsed.recipientName,
              parsed.suggestedNote,
              parsed.bankName
            );
            // Recall user's remembered category for this recipient first before keyword inference
            const remembered = lookupRememberedCategory(autoNote);
            const category =
              remembered ??
              inferCategoryFromSlip(
                parsed.rawText,
                parsed.recipientName ?? parsed.suggestedNote
              );

            try {
              const created = await createTransaction({
                amount: parsed.amount,
                type: "expense",
                category,
                note: autoNote,
                slip_hash: parsed.slipHash,
                transaction_date: parsed.transactionDate,
                category_confirmed: remembered !== null,
              });
              URL.revokeObjectURL(previewUrl);
              savedCount += 1;
              savedAmountSum += created.amount;
              lastSavedLabel = created.note || created.category;

              const createdMs = new Date(created.transaction_date).getTime();
              if (createdMs >= latestSavedMs) {
                latestSavedMs = createdMs;
                latestSavedMonth = getMonthOfIsoDate(created.transaction_date);
              }
              return;
            } catch (saveErr) {
              if (saveErr instanceof ApiError && saveErr.status === 401) {
                URL.revokeObjectURL(previewUrl);
                signOutLocally();
                ocrCancelRef.current = true;
                return;
              }
              if (saveErr instanceof ApiError && saveErr.status === 409) {
                URL.revokeObjectURL(previewUrl);
                duplicateCount += 1;
                return;
              }
            }
          }

          const item: QueuedSlipItem = {
            queueId: crypto.randomUUID(),
            fileName: file.name || `slip-${index + 1}.png`,
            previewUrl,
            parsed,
          };

          setSlipQueue((prev) => [...prev, item]);
          queuedCount += 1;
        } catch {
          URL.revokeObjectURL(previewUrl);
          pushToast("error", `อ่านรูป ${file.name || "นี้"} ไม่ได้`);
        } finally {
          completedCount += 1;
          if (images.length > 1) {
            setBatchStatusText(`อ่านแล้ว ${completedCount} จาก ${images.length} ใบ`);
            setOcrPercent(Math.round((completedCount / images.length) * 100));
          }
        }
      };

      try {
        if (images.length > 1) {
          setBatchStatusText(`อ่านแล้ว 0 จาก ${images.length} ใบ`);
        }

        const runWorkerSlot = async () => {
          while (true) {
            if (ocrCancelRef.current) {
              wasCancelled = true;
              break;
            }
            const idx = nextIndex;
            if (idx >= images.length) break;
            nextIndex += 1;
            await processSingleImage(idx);
          }
        };

        await Promise.all(
          Array.from({ length: pool.concurrency }, () => runWorkerSlot())
        );

        if (savedCount > 0) {
          if (latestSavedMonth && latestSavedMonth !== month) {
            setMonth(latestSavedMonth);
          } else {
            await loadMonthData(month, true);
          }
        }

        if (wasCancelled) {
          pushToast(
            "info",
            savedCount > 0
              ? `หยุดอ่านแล้ว (บันทึกไปแล้ว ${savedCount} ใบ)`
              : "หยุดการอ่านสลิปแล้ว"
          );
        } else if (savedCount === 1 && duplicateCount === 0 && queuedCount === 0) {
          pushToast(
            "success",
            `บันทึกแล้ว ${formatBaht(savedAmountSum)}`,
            lastSavedLabel ?? undefined
          );
        } else if (savedCount > 0) {
          const notes: string[] = [];
          if (duplicateCount > 0) notes.push(`ข้ามซ้ำ ${duplicateCount} ใบ`);
          if (queuedCount > 0) notes.push(`รอตรวจเอง ${queuedCount} ใบ`);
          pushToast(
            "success",
            `บันทึกแล้ว ${savedCount} ใบ (${formatBaht(savedAmountSum)})`,
            notes.length > 0 ? notes.join(" · ") : undefined
          );
        } else if (duplicateCount > 0 && queuedCount === 0) {
          pushToast("warning", `สลิปซ้ำ ${duplicateCount} ใบ (ข้ามแล้ว)`);
        } else if (queuedCount > 0) {
          pushToast(
            "info",
            autoSave ? `อ่านยอดไม่ได้ ${queuedCount} ใบ` : `พร้อมบันทึก ${queuedCount} ใบ`,
            "ดูแล้วกดบันทึกได้เลย"
          );
        }
        if (queuedCount > 0) {
          setView("home");
          window.scrollTo({ top: 0 });
        }
      } finally {
        await pool.release();
        setOcrProcessing(false);
        setOcrPercent(0);
        setOcrStage("");
        setBatchStatusText(null);
      }
    },
    [autoSave, loadMonthData, month, pushToast, signOutLocally]
  );

  // Consume shared images from PWA Web Share Target (?shared=true) ONLY once authenticated
  useEffect(() => {
    if (authState !== "authenticated") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("shared") !== "true") return;

    params.delete("shared");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
    window.history.replaceState({}, "", nextUrl);

    void consumeSharedSlipsFromCache().then((files) => {
      if (files.length > 0) {
        void handleFilesSelected(files);
      }
    });
  }, [authState, handleFilesSelected]);

  // Global Ctrl+V clipboard paste listener
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (
        authState !== "authenticated" ||
        selectedTx ||
        quickEntryOpen ||
        foldersOpen ||
        quickCategorizeOpen ||
        budgetOpen ||
        ocrProcessing
      ) {
        return;
      }
      const items = event.clipboardData?.items;
      if (!items) return;

      const pastedImages: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            pastedImages.push(
              new File([file], file.name || `pasted-slip-${Date.now()}.png`, {
                type: file.type,
              })
            );
          }
        }
      }

      if (pastedImages.length > 0) {
        event.preventDefault();
        void handleFilesSelected(pastedImages);
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [
    authState,
    selectedTx,
    quickEntryOpen,
    foldersOpen,
    quickCategorizeOpen,
    budgetOpen,
    ocrProcessing,
    handleFilesSelected,
  ]);

  const activeSlip = slipQueue[0] ?? null;

  const removeHeadSlip = useCallback(() => {
    setSlipQueue((prev) => {
      if (prev.length === 0) return prev;
      URL.revokeObjectURL(prev[0].previewUrl);
      return prev.slice(1);
    });
    setDuplicateWarning(null);
  }, []);

  const clearAllSlips = useCallback(() => {
    setSlipQueue((prev) => {
      for (const item of prev) {
        URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    setDuplicateWarning(null);
  }, []);

  const applyLocalMonthMutation = useCallback(
    (updater: (prev: Transaction[]) => Transaction[]) => {
      analyticsCacheRef.current.clear();
      setTransactions((prev) => {
        const next = updater(prev);
        let income = 0;
        let expense = 0;
        for (const tx of next) {
          if (isTransferTransaction(tx)) continue;
          if (tx.type === "income") income += tx.amount;
          else expense += tx.amount;
        }
        const round2 = (n: number) => Math.round(n * 100) / 100;
        const nextSummary: MonthlySummary = {
          income: round2(income),
          expense: round2(expense),
          balance: round2(income - expense),
          count: next.length,
        };
        setSummary(nextSummary);
        monthCacheRef.current.set(month, {
          month,
          summary: nextSummary,
          transactions: next,
        });
        return next;
      });
      void loadDailyBudget();
      if (needsAnalyticsRef.current) {
        void loadAnalytics(analyticsYear, month, { force: true });
      }
      getNativeApp()?.notifyDataChanged?.();
    },
    [analyticsYear, loadAnalytics, loadDailyBudget, month]
  );

  async function handleCreateTransaction(input: CreateTransactionInput): Promise<boolean> {
    setSubmittingForm(true);
    setDuplicateWarning(null);

    try {
      const created = await createTransaction(input);
      if (activeSlip && input.slip_hash === activeSlip.parsed.slipHash) {
        removeHeadSlip();
      }
      pushToast(
        "success",
        `บันทึกแล้ว ${formatBaht(created.amount)}`,
        created.note || created.category
      );

      const txMonth = getMonthOfIsoDate(created.transaction_date);
      if (txMonth !== month) {
        monthCacheRef.current.delete(txMonth);
        analyticsCacheRef.current.clear();
        setMonth(txMonth);
      } else {
        applyLocalMonthMutation((prev) => [created, ...prev.filter((tx) => tx.id !== created.id)]);
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return false;
      }
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateWarning("สลิปนี้เคยบันทึกไปแล้ว");
        pushToast("warning", "สลิปนี้เคยบันทึกไปแล้ว");
        return false;
      }
      pushToast("error", "บันทึกไม่สำเร็จ", err instanceof Error ? err.message : undefined);
      return false;
    } finally {
      setSubmittingForm(false);
    }
  }

  async function handleSaveEdit(id: string, input: UpdateTransactionInput) {
    setSavingEdit(true);
    try {
      const updated = await updateTransaction(id, input);
      setSelectedTx(null);
      pushToast("success", "บันทึกการแก้ไขแล้ว");
      const nextMonth = getMonthOfIsoDate(updated.transaction_date);
      if (nextMonth !== month) {
        monthCacheRef.current.delete(nextMonth);
        applyLocalMonthMutation((prev) => prev.filter((tx) => tx.id !== id));
      } else {
        applyLocalMonthMutation((prev) => prev.map((tx) => (tx.id === id ? updated : tx)));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return;
      }
      pushToast("error", "แก้ไขไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleUndoDelete(deletedTx: Transaction) {
    try {
      const restored = await createTransaction({
        amount: deletedTx.amount,
        type: deletedTx.type,
        category: deletedTx.category,
        note: deletedTx.note,
        slip_hash: deletedTx.slip_hash,
        transaction_date: deletedTx.transaction_date,
        category_confirmed: deletedTx.category_confirmed === 1,
        is_transfer: isTransferTransaction(deletedTx),
      });
      const txMonth = getMonthOfIsoDate(restored.transaction_date);
      if (txMonth !== month) {
        monthCacheRef.current.delete(txMonth);
        analyticsCacheRef.current.clear();
        void loadDailyBudget();
      } else {
        applyLocalMonthMutation((prev) =>
          [restored, ...prev.filter((tx) => tx.id !== restored.id)].sort(
            (a, b) => Date.parse(b.transaction_date) - Date.parse(a.transaction_date)
          )
        );
      }
      pushToast("success", "กู้คืนรายการแล้ว", restored.note || restored.category);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return;
      }
      pushToast("error", "กู้คืนไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    }
  }

  async function handleDeleteTransaction(id: string) {
    const snapshot = selectedTx?.id === id ? selectedTx : transactions.find((tx) => tx.id === id) ?? null;
    setDeletingTx(true);
    try {
      await deleteTransaction(id);
      setSelectedTx(null);
      if (snapshot) {
        pushToast(
          "info",
          "ลบรายการแล้ว",
          snapshot.note || snapshot.category,
          {
            label: "เลิกทำ",
            onClick: () => void handleUndoDelete(snapshot),
          }
        );
      } else {
        pushToast("success", "ลบรายการแล้ว");
      }
      applyLocalMonthMutation((prev) => prev.filter((tx) => tx.id !== id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return;
      }
      pushToast("error", "ลบไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      setDeletingTx(false);
    }
  }

  // The new category shows at once and is saved behind the scenes, so sorting many items stays quick.
  async function handleQuickAssignCategory(txIds: string[], category: string, isTransfer = false) {
    const ids = new Set(txIds);
    loadRequestRef.current += 1;
    pendingAssignsRef.current += 1;
    setLoadingTx(false);
    setRefreshing(false);
    setTransactions((prev) =>
      prev.map((tx) =>
        ids.has(tx.id) ? { ...tx, category, category_confirmed: 1, is_transfer: isTransfer ? 1 : 0 } : tx
      )
    );
    try {
      await Promise.all(
        txIds.map((id) =>
          updateTransaction(id, { category, category_confirmed: true, is_transfer: isTransfer })
        )
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return;
      }
      pushToast("error", "จัดหมวดไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      pendingAssignsRef.current -= 1;
      if (pendingAssignsRef.current === 0) {
        void loadMonthData(month, true);
      }
    }
  }

  async function handleUndoQuickAssign(batch: UndoAssignmentBatch) {
    const map = new Map(batch.items.map((item) => [item.id, item]));
    loadRequestRef.current += 1;
    pendingAssignsRef.current += 1;
    setTransactions((prev) =>
      prev.map((tx) => {
        const orig = map.get(tx.id);
        return orig
          ? {
              ...tx,
              category: orig.previousCategory,
              category_confirmed: orig.previousConfirmed,
              is_transfer: orig.previousTransfer,
            }
          : tx;
      })
    );
    try {
      await Promise.all(
        batch.items.map((item) =>
          updateTransaction(item.id, {
            category: item.previousCategory,
            category_confirmed: item.previousConfirmed === 1,
            is_transfer: item.previousTransfer === 1,
          })
        )
      );
      pushToast("info", `ย้อนกลับ "${batch.label}" แล้ว`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        signOutLocally();
        return;
      }
      pushToast("error", "ย้อนกลับไม่สำเร็จ", err instanceof Error ? err.message : undefined);
    } finally {
      pendingAssignsRef.current -= 1;
      if (pendingAssignsRef.current === 0) {
        void loadMonthData(month, true);
      }
    }
  }

  const handleExportCsv = useCallback(() => {
    if (transactions.length === 0) {
      pushToast("info", "เดือนนี้ยังไม่มีรายการให้ส่งออก");
      return;
    }
    downloadTransactionsCsv(month, transactions);
    pushToast("success", `ส่งออก CSV เดือน ${formatMonthLabel(month)} แล้ว`);
  }, [month, pushToast, transactions]);

  function handleSelectBreakdownCategory(category: string | null) {
    setActiveCategoryFilter(category);
    if (!isDesktop && category !== null) setView("home");
    window.scrollTo({ top: 0 });
  }

  function switchView(next: "home" | "summary") {
    setView(next);
    window.scrollTo({ top: 0 });
  }

  function handlePageDragEnter(event: DragEvent<HTMLDivElement>) {
    if (ocrProcessing) return;
    if (Array.from(event.dataTransfer.types).includes("Files")) {
      event.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingPage(true);
    }
  }

  function handlePageDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingPage(false);
    }
  }

  function handlePageDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingPage(false);
    if (ocrProcessing) return;
    const files = Array.from(event.dataTransfer.files)
      .filter((f) => isSupportedSlipImage(f))
      .map((f) => normalizeImageFile(f));
    if (files.length > 0) {
      void handleFilesSelected(files);
    }
  }

  if (authState === "checking") {
    return (
      <div
        role="status"
        aria-label="กำลังเปิดแอพ"
        className="flex min-h-dvh items-center justify-center bg-[var(--hero)]"
      >
        <DogMascot mood="happy" size={96} />
      </div>
    );
  }

  if (authState === "unauthenticated") {
    return (
      <LoginScreen
        theme={theme}
        configured={authConfigured}
        providers={authProviders}
        onToggleTheme={toggleTheme}
        onAuthenticated={(user) => {
          setAuthUser(user);
          setAuthState("authenticated");
        }}
      />
    );
  }

  const nativeApp = getNativeApp();
  // An older Android app keeps its own bottom bar, which already has a settings tab
  const showSettings = !nativeApp || Boolean(nativeApp.webNavReady);
  const openSettings = () => {
    if (nativeApp) nativeApp.openAutoSync();
    else setFoldersOpen(true);
  };
  const pickSlips = () => slipInputRef.current?.click();

  const currentMonth = getCurrentMonthValue();
  const isViewingCurrentMonth = month === currentMonth;

  const monthSwitcher = (
    <div className="flex items-center gap-1">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setMonth((prev) => shiftMonthValue(prev, -1))}
          aria-label="เดือนก่อนหน้า"
          className="icon-btn"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h2 className="min-w-28 text-center text-[17px] font-semibold" aria-live="polite">
          {formatMonthLabel(month)}
        </h2>
        <button
          type="button"
          onClick={() => setMonth((prev) => shiftMonthValue(prev, 1))}
          aria-label="เดือนถัดไป"
          className="icon-btn"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      {!isViewingCurrentMonth && (
        <button
          type="button"
          onClick={() => setMonth(currentMonth)}
          className={`inline-flex min-h-9 items-center rounded-full px-3 text-[12px] font-semibold transition-opacity hover:opacity-90 ${
            isDesktop
              ? "bg-[var(--accent-tint)] text-[var(--accent-ink)]"
              : "bg-[var(--hero-raised)] text-[var(--hero-ink)]"
          }`}
        >
          เดือนนี้
        </button>
      )}
    </div>
  );

  const refreshButton = (
    <button
      type="button"
      disabled={refreshing}
      onClick={handleManualRefresh}
      aria-label="โหลดรายการใหม่"
      className="icon-btn"
    >
      <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
    </button>
  );

  const hero = (
    <BalanceHero
      month={month}
      summary={summary}
      snapshot={dailyBudgetSnapshot}
      view={!isDesktop && view === "summary" ? "month" : "today"}
      loading={loadingTx}
      loadingBudget={loadingBudget}
      unavailable={txError !== null}
      ocrProcessing={ocrProcessing}
      onEditBudget={() => setBudgetOpen(true)}
      onOpenSummary={!isDesktop && view === "home" ? () => switchView("summary") : undefined}
      fullBleed={!isDesktop}
      topBar={
        isDesktop ? undefined : (
          <div className="-mx-3 flex items-center justify-between pt-1.5">
            {monthSwitcher}
            {refreshButton}
          </div>
        )
      }
    />
  );

  const notices = (
    <div className="space-y-2 px-4 empty:hidden lg:px-5 [&:not(:empty)]:pb-3">
      {ocrProcessing && (
        <div className="rounded-2xl bg-[var(--accent-tint)] px-4 py-3 text-[var(--accent-ink)]" aria-live="polite">
          <div className="flex min-h-7 items-center justify-between gap-3 text-[15px]">
            <span className="min-w-0 truncate font-semibold">{batchStatusText ?? ocrStage}</span>
            {batchStatusText && (
              <button
                type="button"
                onClick={handleCancelOcr}
                className="btn -my-2 bg-[var(--bg-surface)] text-[var(--text-ink)]"
              >
                หยุด
              </button>
            )}
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={ocrPercent}
            aria-label="ความคืบหน้าการอ่านสลิป"
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent-text)] transition-[width] duration-200 ease-out"
              style={{ width: `${Math.max(6, Math.min(100, ocrPercent))}%` }}
            />
          </div>
        </div>
      )}
      {pendingFolders.length > 0 && (
        <button
          type="button"
          onClick={() => setFolderReconnectTrigger((n) => n + 1)}
          className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-[var(--accent-tint)] px-4 py-2.5 text-left text-[15px] text-[var(--accent-ink)]"
        >
          <FolderSync className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            แตะเพื่อเฝ้าโฟลเดอร์ {pendingFolders.map((folder) => folder.label).join(", ")} ต่อ
          </span>
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden="true" />
        </button>
      )}
      {uncategorizedItems.length > 0 && (
        <button
          type="button"
          onClick={() => setQuickCategorizeOpen(true)}
          style={{ background: "var(--warn-bg)" }}
          className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-[var(--warn-border)] px-4 py-2.5 text-left text-[15px] font-medium text-[var(--warn)] transition-opacity hover:opacity-90"
        >
          <span
            style={{ background: "var(--action-bg)" }}
            className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1.5 font-semibold text-[var(--action-ink)] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
          >
            {formatCount(uncategorizedItems.length)}
          </span>
          <span className="flex-1">รายการรอเลือกหมวด</span>
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const ledger = (
    <>
      {notices}
      {activeSlip && (
        <Suspense fallback={null}>
          <VerificationForm
            activeSlip={activeSlip}
            queueCount={slipQueue.length}
            submitting={submittingForm}
            duplicateWarning={duplicateWarning}
            onSubmit={handleCreateTransaction}
            onSkipSlip={removeHeadSlip}
            onClearAllSlips={clearAllSlips}
          />
        </Suspense>
      )}
      <TransactionList
        key={month}
        transactions={transactions}
        loading={loadingTx}
        error={txError}
        activeCategoryFilter={activeCategoryFilter}
        stickyTop={isDesktop ? "64px" : "env(safe-area-inset-top, 0px)"}
        onChangeCategoryFilter={setActiveCategoryFilter}
        onRetry={() => void loadMonthData(month)}
        onSelectTransaction={setSelectedTx}
        onPickSlips={pickSlips}
        onQuickEntry={() => setQuickEntryOpen(true)}
      />
    </>
  );

  const retryInsights = () => {
    if (txError === null) {
      void loadAnalytics(analyticsYear, month, { force: true });
      return;
    }
    setAnalyticsYear(Number.parseInt(month.slice(0, 4), 10));
    void loadMonthData(month);
  };

  const insights = analyticsError && !loadingAnalytics && analytics === null ? (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <DogMascot mood="worried" size={72} />
      <p className="text-[17px] font-bold">โหลดสรุปไม่ได้</p>
      <button type="button" onClick={retryInsights} className="btn btn-quiet">
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        ลองใหม่
      </button>
    </div>
  ) : (
    <div className="space-y-4">
      <Suspense fallback={<div className="h-56 animate-pulse rounded-2xl bg-[var(--bg-subtle)]" />}>
        <SpendingCharts
          analytics={analytics}
          transactions={transactions}
          loading={loadingAnalytics || analytics === null}
          dailyBudget={dailyBudgetSnapshot?.daily_budget ?? null}
          selectedYear={analyticsYear}
          selectedMonth={month}
          onChangeYear={handleChangeAnalyticsYear}
          onSelectMonth={setMonth}
        />
      </Suspense>
      <CategoryBreakdown
        month={month}
        transactions={transactions}
        activeCategory={activeCategoryFilter}
        categoryBudgets={dailyBudgetSnapshot?.category_budgets}
        onSelectCategory={handleSelectBreakdownCategory}
        onOpenQuickCategorize={
          uncategorizedItems.length > 0 ? () => setQuickCategorizeOpen(true) : undefined
        }
        onEditBudget={() => setBudgetOpen(true)}
      />
      {transactions.length > 0 && (
        <div className="pt-1">
          <button type="button" onClick={handleExportCsv} className="btn btn-surface w-full">
            <Download className="h-[18px] w-[18px]" aria-hidden="true" />
            ส่งออก CSV ({formatMonthLabel(month)})
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div
      onDragEnter={handlePageDragEnter}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
        }
      }}
      onDragLeave={handlePageDragLeave}
      onDrop={handlePageDrop}
      className="min-h-dvh"
    >
      <input
        ref={slipInputRef}
        type="file"
        accept="image/*"
        multiple
        disabled={ocrProcessing}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
            .filter((file) => isSupportedSlipImage(file))
            .map((file) => normalizeImageFile(file));
          if (files.length > 0) {
            void handleFilesSelected(files);
          }
          event.target.value = "";
        }}
        className="sr-only"
        id="slip-file-input"
        tabIndex={-1}
        aria-label="เลือกรูปสลิป"
      />

      {isDraggingPage && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-6">
          <div className="panel flex flex-col items-center gap-3 px-10 py-8 text-center">
            <DogMascot mood="sniffing" size={88} />
            <p className="text-[17px] font-bold">ปล่อยรูปสลิปตรงนี้ได้เลย</p>
          </div>
        </div>
      )}

      {isDesktop ? (
        <>
          <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
              <div className="flex items-center gap-2.5">
                <DogMascot mood={ocrProcessing ? "sniffing" : "happy"} size={38} />
                <h1 className="text-[17px] font-extrabold tracking-tight">DogSearch</h1>
              </div>
              {monthSwitcher}
              <div className="flex items-center gap-1">
                {refreshButton}
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === "dark" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด"}
                  className="icon-btn"
                >
                  {theme === "dark" ? (
                    <Sun className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Moon className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
                {showSettings && (
                  <button
                    type="button"
                    onClick={openSettings}
                    aria-label={
                      activeFolderCount > 0
                        ? `บัญชีและตั้งค่า กำลังเฝ้า ${activeFolderCount} โฟลเดอร์`
                        : "บัญชีและตั้งค่า"
                    }
                    className="relative inline-flex min-h-10 max-w-48 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pr-3.5 pl-1.5 text-[13px] font-semibold text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    {authUser?.avatarUrl ? (
                      <img
                        src={authUser.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[12px] font-bold text-white">
                        {getAvatarInitial(authUser?.name ?? "D")}
                      </span>
                    )}
                    <span className="truncate">{authUser?.name ?? "ตั้งค่า"}</span>
                    <Settings className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    {activeFolderCount > 0 && (
                      <span className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-surface)] bg-[var(--accent-text)]" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  aria-label="ออกจากระบบ"
                  className="icon-btn"
                >
                  <LogOut className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-6 px-6 py-6">
            <div className="pt-1 pb-4">{ledger}</div>
            <aside className="space-y-4">
              {hero}
              {!txError && (
                <div className="day-card grid grid-cols-3 divide-x divide-[var(--border-hairline)] px-1 py-3.5">
                  <div className="min-w-0 px-3">
                    <p className="text-[12px] font-medium text-[var(--text-muted)]">รับเดือนนี้</p>
                    <p
                      title={loadingTx ? undefined : formatBaht(summary.income)}
                      className="mt-0.5 truncate text-[15.5px] font-bold tracking-tight text-[var(--income)]"
                    >
                      {loadingTx ? "–" : formatBahtShort(summary.income)}
                    </p>
                  </div>
                  <div className="min-w-0 px-3">
                    <p className="text-[12px] font-medium text-[var(--text-muted)]">จ่ายเดือนนี้</p>
                    <p
                      title={loadingTx ? undefined : formatBaht(summary.expense)}
                      className="mt-0.5 truncate text-[15.5px] font-bold tracking-tight text-[var(--text-ink)]"
                    >
                      {loadingTx ? "–" : formatBahtShort(summary.expense)}
                    </p>
                  </div>
                  <div className="min-w-0 px-3">
                    <p className="text-[12px] font-medium text-[var(--text-muted)]">
                      {summary.balance < 0 ? "เกินรายรับ" : "คงเหลือ"}
                    </p>
                    <p
                      title={loadingTx ? undefined : formatBaht(summary.balance)}
                      className={`mt-0.5 truncate text-[15.5px] font-bold tracking-tight ${
                        summary.balance < 0 ? "text-[var(--expense-ink)]" : "text-[var(--text-ink)]"
                      }`}
                    >
                      {loadingTx ? "–" : formatBahtShort(Math.abs(summary.balance))}
                    </p>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <button type="button" disabled={ocrProcessing} onClick={pickSlips} className="btn btn-action">
                  <ImagePlus className="h-5 w-5" aria-hidden="true" />
                  เพิ่มสลิป
                </button>
                <button
                  type="button"
                  onClick={() => setQuickEntryOpen(true)}
                  className="btn btn-surface"
                >
                  <PencilLine className="h-5 w-5" aria-hidden="true" />
                  จดเอง
                </button>
              </div>
              <p className="text-center text-[12.5px] text-[var(--text-faint)]">
                ลากรูปสลิปมาวางหรือกด Ctrl+V ก็ได้
              </p>
              <div>{insights}</div>
            </aside>
          </main>
        </>
      ) : (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 top-0 z-20 h-[env(safe-area-inset-top)] bg-[var(--hero)]"
          />
          <main className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] pb-[calc(6.25rem+env(safe-area-inset-bottom))]">
            <h1 className="sr-only">DogSearch</h1>
            {hero}
            <div className="relative z-10 -mt-6 flex-1 rounded-t-[28px] bg-[var(--bg-canvas)] pt-4">
              {view === "home" ? ledger : <div className="px-4 pb-2">{insights}</div>}
            </div>
          </main>

          <nav
            aria-label="เมนูหลัก"
            className="pointer-events-none fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex justify-center"
          >
            <div
              className={`dock-shell pointer-events-auto grid w-full max-w-md items-center px-2 py-1.5 ${
                showSettings ? "grid-cols-5" : "grid-cols-4"
              }`}
            >
              <NavButton
                label="รายการ"
                active={view === "home" && !quickEntryOpen && !foldersOpen}
                onClick={() => switchView("home")}
                icon={
                  <ReceiptText
                    className="h-[20px] w-[20px]"
                    strokeWidth={view === "home" && !quickEntryOpen && !foldersOpen ? 2.4 : 1.85}
                    aria-hidden="true"
                  />
                }
              />
              <NavButton
                label="สรุป"
                active={view === "summary" && !quickEntryOpen && !foldersOpen}
                onClick={() => switchView("summary")}
                icon={
                  <ChartColumn
                    className="h-[20px] w-[20px]"
                    strokeWidth={view === "summary" && !quickEntryOpen && !foldersOpen ? 2.4 : 1.85}
                    aria-hidden="true"
                  />
                }
              />
              <button
                type="button"
                disabled={ocrProcessing}
                onClick={pickSlips}
                aria-label="เพิ่มสลิป"
                className="group flex min-w-0 flex-col items-center justify-center py-0.5 disabled:opacity-50"
              >
                <span
                  className="flex h-11 w-12 items-center justify-center rounded-2xl text-[var(--action-ink)] transition-transform duration-150 group-active:scale-92"
                  style={{
                    background: "var(--action-bg)",
                    boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.45), var(--lift-shadow)",
                  }}
                >
                  <ImagePlus className="h-[21px] w-[21px]" strokeWidth={2.3} aria-hidden="true" />
                </span>
              </button>
              <NavButton
                label="จดเอง"
                active={quickEntryOpen}
                isDialogTrigger
                onClick={() => setQuickEntryOpen(true)}
                icon={
                  <PencilLine
                    className="h-[20px] w-[20px]"
                    strokeWidth={quickEntryOpen ? 2.4 : 1.85}
                    aria-hidden="true"
                  />
                }
              />
              {showSettings && (
                <NavButton
                  label="ตั้งค่า"
                  active={foldersOpen}
                  isDialogTrigger
                  badgeDot={activeFolderCount > 0}
                  onClick={openSettings}
                  icon={
                    <Settings
                      className="h-[20px] w-[20px]"
                      strokeWidth={foldersOpen ? 2.4 : 1.85}
                      aria-hidden="true"
                    />
                  }
                />
              )}
            </div>
          </nav>
        </>
      )}

      <Suspense fallback={null}>
        {budgetOpen && (
          <BudgetSheet
            open={budgetOpen}
            snapshot={dailyBudgetSnapshot}
            saving={savingBudget}
            onClose={() => setBudgetOpen(false)}
            onSaveBudget={handleSaveBudgetSettings}
          />
        )}

        {quickEntryOpen && (
          <QuickEntryModal
            open={quickEntryOpen}
            submitting={submittingForm}
            onClose={() => setQuickEntryOpen(false)}
            onSubmit={handleCreateTransaction}
          />
        )}

        {quickCategorizeOpen && (
          <QuickCategorizeModal
            open={quickCategorizeOpen}
            uncategorizedItems={uncategorizedItems}
            onClose={() => setQuickCategorizeOpen(false)}
            onAssignCategory={(ids, category, isTransfer) =>
              void handleQuickAssignCategory(ids, category, isTransfer)
            }
            onUndoAssignment={(batch) => void handleUndoQuickAssign(batch)}
            onEditTransaction={(tx) => setSelectedTx(tx)}
          />
        )}

        {!nativeApp && (
          <FolderWatcherPanel
            open={foldersOpen}
            onClose={() => setFoldersOpen(false)}
            user={authUser}
            onUserUpdated={setAuthUser}
            theme={theme}
            onToggleTheme={toggleTheme}
            onDeleteAllTransactions={handleDeleteAllTransactions}
            deletingAll={deletingAll}
            onLogout={() => void handleLogout()}
            ocrProcessing={ocrProcessing}
            autoSave={autoSave}
            onToggleAutoSave={toggleAutoSave}
            onActiveCountChange={setActiveFolderCount}
            onPendingPermissionChange={setPendingFolders}
            reconnectTrigger={folderReconnectTrigger}
            onNewSlipsDetected={handleFilesSelected}
            onExportCsv={handleExportCsv}
            canExportCsv={transactions.length > 0}
            onNotify={pushToast}
          />
        )}

        {selectedTx && (
          <TransactionDetailModal
            transaction={selectedTx}
            saving={savingEdit}
            deleting={deletingTx}
            onClose={() => setSelectedTx(null)}
            onSave={handleSaveEdit}
            onDelete={handleDeleteTransaction}
          />
        )}
      </Suspense>

      <ToastContainer
        toasts={toasts}
        onDismiss={dismissToast}
        onPause={pauseToastTimer}
        onResume={resumeToastTimer}
      />
    </div>
  );
}

interface NavButtonProps {
  label: string;
  icon: ReactNode;
  active?: boolean;
  isDialogTrigger?: boolean;
  badgeDot?: boolean;
  onClick: () => void;
}

function NavButton({
  label,
  icon,
  active = false,
  isDialogTrigger = false,
  badgeDot = false,
  onClick,
}: NavButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={!isDialogTrigger && active ? "page" : undefined}
      aria-haspopup={isDialogTrigger ? "dialog" : undefined}
      aria-expanded={isDialogTrigger ? active : undefined}
      className={`group flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl text-[10.5px] transition-colors active:scale-95 ${
        active ? "font-bold text-[var(--accent-text)]" : "font-medium text-[var(--text-muted)]"
      }`}
    >
      <span
        style={active ? { background: "var(--accent-tint-bg)" } : undefined}
        className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${
          active
            ? "text-[var(--accent-ink)]"
            : "text-[var(--text-muted)] group-hover:bg-[var(--bg-subtle)]"
        }`}
      >
        {icon}
        {badgeDot && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-2.5 h-2 w-2 rounded-full bg-[var(--accent-text)]"
          />
        )}
      </span>
      <span className="leading-none">{label}</span>
    </button>
  );
}

export default App;
