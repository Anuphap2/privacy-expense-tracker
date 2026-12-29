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
  bankName: string | null;
  recipientName: string | null;
  suggestedNote: string | null;
  rawText: string;
  slipHash: string | null;
  durationMs?: number;
}

export const DEFAULT_CATEGORIES = [
  "อาหาร",
  "เดินทาง",
  "ช้อปปิ้ง",
  "บิล",
  "ทั่วไป",
  "เงินเดือน",
  "อื่นๆ",
] as const;
