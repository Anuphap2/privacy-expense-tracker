export type TransactionType = "income" | "expense";

export type EntryMode = "expense" | "income" | "transfer";

export type AuthProvider = "google" | "local" | "guest" | "owner";

export interface AuthUser {
  id: string;
  provider: AuthProvider;
  name: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
}

export interface AuthProviders {
  google: boolean;
  account: boolean;
  guest: boolean;
  pin: boolean;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  configured: boolean;
  providers: AuthProviders;
  user: AuthUser | null;
}

export interface Transaction {
  id: string;
  amount: number;
  type: TransactionType;
  category: string;
  note: string | null;
  slip_hash: string | null;
  transaction_date: string;
  created_at: string;
  /** 1 when the user picked the category, 0 when it was filled in automatically. */
  category_confirmed?: number;
  /** 1 when this row is a self-transfer excluded from income/expense/budget totals. */
  is_transfer?: number;
}

export interface MonthlySummary {
  income: number;
  expense: number;
  balance: number;
  count: number;
}

export interface TransactionsResponse {
  month: string;
  summary: MonthlySummary;
  transactions: Transaction[];
}

export interface SearchTransactionsResponse {
  query: string;
  summary: MonthlySummary;
  transactions: Transaction[];
}

export interface DailyBudgetSnapshot {
  daily_budget: number | null;
  monthly_budget?: number | null;
  category_budgets?: Record<string, number>;
  today_date: string;
  today_expense: number;
  today_income: number;
  today_count: number;
  remaining_today: number | null;
  current_month?: string;
  month_expense?: number;
  month_income?: number;
  month_balance?: number;
  month_count?: number;
  remaining_month?: number | null;
  days_remaining_in_month?: number;
  safe_daily_spend?: number | null;
}

export interface BudgetSettingsUpdate {
  daily_budget?: number | null;
  monthly_budget?: number | null;
  category_budgets?: Record<string, number>;
}

export interface MonthlyAnalyticsPoint {
  month: string;
  monthIndex: number;
  label: string;
  income: number;
  expense: number;
  balance: number;
  count: number;
}

export interface DailyAnalyticsPoint {
  day: number;
  date: string;
  income: number;
  expense: number;
  count: number;
}

export interface AnalyticsResponse {
  year: number;
  month: string;
  yearSummary: MonthlySummary;
  monthSummary: MonthlySummary;
  monthly: MonthlyAnalyticsPoint[];
  daily: DailyAnalyticsPoint[];
}

export interface CreateTransactionInput {
  amount: number;
  type: TransactionType;
  category: string;
  note?: string | null;
  slip_hash?: string | null;
  transaction_date: string;
  category_confirmed?: boolean;
  is_transfer?: boolean;
}

export interface UpdateTransactionInput {
  amount?: number;
  type?: TransactionType;
  category?: string;
  note?: string | null;
  transaction_date?: string;
  category_confirmed?: boolean;
  is_transfer?: boolean;
}

export interface ParsedSlipData {
  amount: number | null;
  transactionDate: string;
  dateDetected: boolean;
  rawText: string;
  slipHash: string | null;
  bankName: string | null;
  recipientName: string | null;
  suggestedNote: string | null;
  durationMs?: number;
}

export const EXPENSE_CATEGORIES = [
  "อาหาร",
  "เดินทาง",
  "ช้อปปิ้ง",
  "บิล",
  "สุขภาพ",
  "ทั่วไป",
] as const;

export const INCOME_CATEGORIES = [
  "เงินเดือน",
  "ฟรีแลนซ์",
  "ครอบครัวโอน",
  "โบนัส",
  "รายรับอื่น",
] as const;

export const TRANSFER_CATEGORY = "โอนเอง";

export const DEFAULT_CATEGORIES = [...EXPENSE_CATEGORIES] as const;

export function getCategoriesForType(type: TransactionType): readonly string[] {
  return type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

/** Label and filter key for expenses still waiting for the user to pick a category. */
export const UNCATEGORIZED_LABEL = "รอจัดหมวด";
export const UNCATEGORIZED_FILTER = "__uncategorized__";

export function isTransferTransaction(tx: Pick<Transaction, "is_transfer">): boolean {
  return Boolean(tx.is_transfer);
}

export function isUncategorizedExpense(
  tx: Pick<Transaction, "type" | "category" | "category_confirmed" | "is_transfer">
): boolean {
  if (tx.is_transfer) return false;
  return (
    tx.type === "expense" &&
    !tx.category_confirmed &&
    (tx.category === "ทั่วไป" || tx.category === "อื่นๆ" || !tx.category.trim())
  );
}
