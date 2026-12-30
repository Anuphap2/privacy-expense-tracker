import type {
  AnalyticsResponse,
  CreateTransactionInput,
  DailyBudgetSnapshot,
  Transaction,
  TransactionsResponse,
  UpdateTransactionInput,
} from "../types";

export class ApiError extends Error {
  status: number;
  code?: string;
  existingId?: string;

  constructor(message: string, status: number, code?: string, existingId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.existingId = existingId;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      ...init,
    });
  } catch {
    // The browser's own message is in English ("Failed to fetch")
    throw new ApiError("ต่ออินเทอร์เน็ตไม่ได้ เช็กเน็ตแล้วลองใหม่", 0, "OFFLINE");
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const message =
      typeof payload.error === "string"
        ? payload.error
        : `คำขอล้มเหลว (${response.status})`;
    throw new ApiError(
      message,
      response.status,
      typeof payload.code === "string" ? payload.code : undefined,
      typeof payload.existingId === "string" ? payload.existingId : undefined
    );
  }

  return payload as T;
}

export async function fetchAuthStatus(): Promise<{ authenticated: boolean; configured: boolean }> {
  return requestJson<{ authenticated: boolean; configured: boolean }>("/api/auth/me", {
    method: "GET",
  });
}

export async function loginWithPassword(password: string): Promise<void> {
  await requestJson<{ authenticated: boolean }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

export async function logoutSession(): Promise<void> {
  await requestJson<{ authenticated: boolean }>("/api/auth/logout", {
    method: "POST",
  });
}

export async function fetchTransactions(month: string): Promise<TransactionsResponse> {
  const params = new URLSearchParams({ month });
  return requestJson<TransactionsResponse>(`/api/transactions?${params.toString()}`, {
    method: "GET",
  });
}

export async function createTransaction(input: CreateTransactionInput): Promise<Transaction> {
  const data = await requestJson<{ transaction: Transaction }>("/api/transactions", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.transaction;
}

export async function updateTransaction(
  id: string,
  input: UpdateTransactionInput
): Promise<Transaction> {
  const data = await requestJson<{ transaction: Transaction }>(
    `/api/transactions/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    }
  );
  return data.transaction;
}

export async function deleteTransaction(id: string): Promise<void> {
  await requestJson<{ deleted: boolean; id: string }>(
    `/api/transactions/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    }
  );
}

export async function deleteAllTransactions(): Promise<{ deleted: boolean; count: number }> {
  return requestJson<{ deleted: boolean; count: number }>("/api/transactions?confirm=all", {
    method: "DELETE",
  });
}

export async function fetchDailyBudget(): Promise<DailyBudgetSnapshot> {
  return requestJson<DailyBudgetSnapshot>("/api/settings", {
    method: "GET",
  });
}

export async function updateDailyBudget(dailyBudget: number | null): Promise<DailyBudgetSnapshot> {
  return requestJson<DailyBudgetSnapshot>("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ daily_budget: dailyBudget }),
  });
}

export async function fetchAnalytics(year: number, month: string): Promise<AnalyticsResponse> {
  const params = new URLSearchParams({ year: String(year), month });
  return requestJson<AnalyticsResponse>(`/api/transactions/analytics?${params.toString()}`, {
    method: "GET",
  });
}
