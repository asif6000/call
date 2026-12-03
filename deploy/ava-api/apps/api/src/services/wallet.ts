import { config } from "../config";
import { db } from "../lib/supabase";
import { AppError, InsufficientBalanceError, NotFoundError } from "../lib/errors";

export interface WalletRecord {
  id: string;
  user_id: string;
  balance: number;
  currency: string;
  updated_at: string;
}

function toWallet(row: any): WalletRecord | null {
  if (!row) return null;
  return {
    ...row,
    balance: Number(row.balance),
  };
}

export async function getWallet(userId: string): Promise<WalletRecord> {
  const { data, error } = await db()
    .from("wallets")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (data) return toWallet(data)!;

  const { data: created, error: createError } = await db()
    .from("wallets")
    .insert({ user_id: userId, balance: 0, currency: config.telephony.currency })
    .select("*")
    .single();
  if (createError) {
    if (createError.code === "23505") {
      const { data: existing } = await db()
        .from("wallets")
        .select("*")
        .eq("user_id", userId)
        .single();
      return toWallet(existing)!;
    }
    throw createError;
  }
  return toWallet(created)!;
}

export interface WalletTransactionFilters {
  userId: string | null;
  limit?: number;
  offset?: number;
  type?: string | null;
  from?: string | null;
  to?: string | null;
  search?: string | null;
}

export async function listWalletTransactions(
  filters: WalletTransactionFilters,
): Promise<{ items: any[]; total: number }> {
  const limit = filters.limit ?? 50;
  const offset = filters.offset ?? 0;
  let query = db()
    .from("wallet_transactions")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (filters.userId) query = query.eq("user_id", filters.userId);
  if (filters.type) query = query.eq("transaction_type", filters.type);
  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  if (filters.search) {
    const term = filters.search.replace(/[,()%]/g, " ").trim();
    if (term) {
      query = query.or(`description.ilike.%${term}%,reference_id.ilike.%${term}%`);
    }
  }

  const { data, error, count } = await query;
  if (error) throw error;
  return {
    items: (data ?? []).map((row: any) => ({
      ...row,
      amount: Number(row.amount),
      balance_after: Number(row.balance_after),
    })),
    total: count ?? 0,
  };
}

export async function applyWalletTransaction(input: {
  userId: string;
  amount: number;
  type: "topup" | "call_reserve" | "call_charge" | "refund" | "adjustment";
  idempotencyKey: string;
  referenceId?: string | null;
  description?: string | null;
  allowNegative?: boolean;
}): Promise<any> {
  const { data, error } = await db().rpc("apply_wallet_transaction", {
    p_user_id: input.userId,
    p_amount: input.amount,
    p_type: input.type,
    p_idempotency_key: input.idempotencyKey,
    p_reference_id: input.referenceId ?? null,
    p_description: input.description ?? null,
    p_allow_negative: input.allowNegative ?? false,
  });

  if (error) {
    if (String(error.message ?? "").includes("INSUFFICIENT_BALANCE")) {
      throw new InsufficientBalanceError();
    }
    throw error;
  }
  return data;
}

export async function topUpWallet(input: {
  userId: string;
  amount: number;
  description: string;
  adminId: string;
}): Promise<WalletRecord> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new AppError(400, "INVALID_AMOUNT", "Top-up amount must be greater than zero");
  }
  if (input.amount > 1_000_000) {
    throw new AppError(400, "INVALID_AMOUNT", "Top-up amount exceeds the allowed maximum");
  }
  await getWallet(input.userId);
  const key = `topup:${input.adminId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  await applyWalletTransaction({
    userId: input.userId,
    amount: Math.round(input.amount * 100) / 100,
    type: "topup",
    idempotencyKey: key,
    referenceId: `manual-topup:${key}`,
    description: input.description,
  });
  return getWallet(input.userId);
}

export async function settleCallWallet(input: {
  userId: string;
  callRequestId: string;
  heldAmount: number;
  actualCost: number;
  outcome: "completed" | "failed";
  description?: string;
}): Promise<any> {
  const { data, error } = await db().rpc("settle_call_wallet", {
    p_user_id: input.userId,
    p_call_request_id: input.callRequestId,
    p_held: input.heldAmount,
    p_actual: input.actualCost,
    p_outcome: input.outcome,
    p_description: input.description ?? null,
  });
  if (error) throw error;
  return data;
}

export async function requireWalletResource(userId: string): Promise<WalletRecord> {
  const wallet = await getWallet(userId);
  if (!wallet) throw new NotFoundError("Wallet");
  return wallet;
}
