export type TransactionType = "income" | "expense";

export interface Transaction {
  id: string;
  amount: number;
  type: TransactionType;
  category: string;
  note: string | null;
  slip_hash: string | null;
  transaction_date: string;
  created_at: string;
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

export interface CreateTransactionInput {
  amount: number;
  type: TransactionType;
  category: string;
  note?: string | null;
  slip_hash?: string | null;
  transaction_date: string;
}

export interface UpdateTransactionInput {
  amount?: number;
  type?: TransactionType;
  category?: string;
  note?: string | null;
  transaction_date?: string;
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

export const DEFAULT_CATEGORIES = [...EXPENSE_CATEGORIES] as const;

export function getCategoriesForType(type: TransactionType): readonly string[] {
  return type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

export function isUncategorizedExpense(tx: Pick<Transaction, "type" | "category">): boolean {
  return tx.type === "expense" && (tx.category === "ทั่วไป" || tx.category === "อื่นๆ" || !tx.category.trim());
}
