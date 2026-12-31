import type { Transaction } from "../types";
import { getDisplayName } from "./format";

const FORMULA_PREFIX_REGEX = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Prevents spreadsheet formula execution (CSV injection) in exported text columns. */
function escapeCsvTextCell(value: string): string {
  const safe = FORMULA_PREFIX_REGEX.test(value) ? `'${value}` : value;
  return escapeCsvCell(safe);
}

function toBangkokDateAndTime(isoString: string): { date: string; time: string } {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return { date: isoString, time: "" };
  }
  const bkk = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
  const y = bkk.getUTCFullYear();
  const m = String(bkk.getUTCMonth() + 1).padStart(2, "0");
  const d = String(bkk.getUTCDate()).padStart(2, "0");
  const hh = String(bkk.getUTCHours()).padStart(2, "0");
  const mm = String(bkk.getUTCMinutes()).padStart(2, "0");
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

/**
 * Generates a UTF-8 BOM CSV string so Thai characters open cleanly in Microsoft Excel & Google Sheets.
 */
export function buildTransactionsCsv(transactions: Transaction[]): string {
  const header = ["วันที่", "เวลา", "ประเภท", "หมวดหมู่", "รายการ", "จำนวนเงิน (บาท)"];
  const rows = transactions.map((tx) => {
    const { date, time } = toBangkokDateAndTime(tx.transaction_date);
    const typeLabel = tx.type === "income" ? "รายรับ" : "รายจ่าย";
    const name = getDisplayName(tx.note, tx.category);
    const signedAmount = tx.type === "income" ? tx.amount : -tx.amount;
    return [
      escapeCsvTextCell(date),
      escapeCsvTextCell(time),
      escapeCsvTextCell(typeLabel),
      escapeCsvTextCell(tx.category),
      escapeCsvTextCell(name),
      escapeCsvCell(signedAmount.toFixed(2)),
    ];
  });

  return `\uFEFF${[header.map(escapeCsvCell), ...rows].map((row) => row.join(",")).join("\r\n")}\r\n`;
}

export function downloadTransactionsCsv(month: string, transactions: Transaction[]): void {
  const csv = buildTransactionsCsv(transactions);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `dogsearch-${month}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
