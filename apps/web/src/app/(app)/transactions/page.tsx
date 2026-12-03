"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  Filter,
  RotateCcw,
  Search,
  ReceiptText,
  Users,
  Wallet as WalletIcon,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { useApi, useDebouncedValue } from "@/lib/hooks";
import type { MeResponse, Paginated, Wallet } from "@/lib/types";
import { formatCurrency, formatDate, titleCase, truncate } from "@/lib/utils";

interface WalletTransaction {
  id: string;
  user_id: string;
  transaction_type: string;
  amount: number;
  balance_after: number;
  currency: string;
  reference_id: string | null;
  description: string | null;
  created_at: string;
}

interface AdminWallet extends Wallet {
  profiles?: { email: string | null; full_name: string | null } | null;
}

const TYPE_VARIANT: Record<string, "success" | "danger" | "warning" | "info" | "primary"> = {
  topup: "success",
  call_charge: "danger",
  call_reserve: "warning",
  refund: "info",
  adjustment: "primary",
};

const TYPES = ["", "topup", "call_reserve", "call_charge", "refund", "adjustment"];

export default function TransactionsPage() {
  const me = useApi<MeResponse>("/api/me");
  const walletApi = useApi<{ wallet: Wallet }>("/api/wallet");
  const isAdmin = me.data?.role === "admin";
  const allWallets = useApi<{ items: AdminWallet[] }>(isAdmin ? "/api/wallet/all" : null);

  const [scopeAll, setScopeAll] = useState(false);
  const [userFilter, setUserFilter] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search, 350);

  const path = useMemo(() => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: "25",
    });
    if (scopeAll && isAdmin) {
      params.set("all", "true");
      if (userFilter) params.set("user_id", userFilter);
    }
    if (type) params.set("type", type);
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (from) params.set("from", `${from}T00:00:00.000Z`);
    if (to) params.set("to", `${to}T23:59:59.999Z`);
    return `/api/wallet/transactions?${params.toString()}`;
  }, [page, scopeAll, isAdmin, userFilter, type, debouncedSearch, from, to]);

  const txApi = useApi<Paginated<WalletTransaction>>(path);
  const currency = walletApi.data?.wallet.currency ?? "USD";

  const userMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of allWallets.data?.items ?? []) {
      map.set(
        item.user_id,
        item.profiles?.full_name || item.profiles?.email || item.user_id,
      );
    }
    if (me.data?.profile) {
      map.set(
        me.data.profile.id,
        me.data.profile.full_name || me.data.profile.email || "My account",
      );
    }
    return map;
  }, [allWallets.data, me.data]);

  const pageTotals = useMemo(() => {
    const items = txApi.data?.items ?? [];
    let credits = 0;
    let debits = 0;
    for (const item of items) {
      if (item.amount > 0) credits += item.amount;
      else debits += Math.abs(item.amount);
    }
    return { credits, debits };
  }, [txApi.data]);

  function resetFilters() {
    setType("");
    setSearch("");
    setFrom("");
    setTo("");
    setUserFilter("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transactions"
        description="Immutable wallet ledger: manual credits, call reserves, settlements and refunds."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/wallet">
              <WalletIcon className="h-4 w-4" /> Wallet
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Wallet balance</p>
              <p className="mt-1 text-xl font-semibold">
                {formatCurrency(walletApi.data?.wallet.balance, currency)}
              </p>
            </div>
            <span className="rounded-full bg-indigo-50 p-2 text-indigo-600">
              <WalletIcon className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Credits on this page</p>
              <p className="mt-1 text-xl font-semibold text-emerald-600">
                +{formatCurrency(pageTotals.credits, currency)}
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 p-2 text-emerald-600">
              <ArrowDownLeft className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Debits on this page</p>
              <p className="mt-1 text-xl font-semibold text-rose-600">
                -{formatCurrency(pageTotals.debits, currency)}
              </p>
            </div>
            <span className="rounded-full bg-rose-50 p-2 text-rose-600">
              <ArrowUpRight className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle className="flex items-center gap-2">
              <ReceiptText className="h-4 w-4 text-indigo-500" /> Ledger
            </CardTitle>
            {isAdmin ? (
              <div className="inline-flex rounded-lg border bg-slate-50 p-1">
                <button
                  onClick={() => {
                    setScopeAll(false);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    !scopeAll ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
                >
                  My transactions
                </button>
                <button
                  onClick={() => {
                    setScopeAll(true);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    scopeAll ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
                >
                  <Users className="mr-1 inline h-3.5 w-3.5" />
                  All users
                </button>
              </div>
            ) : null}
          </div>

          <div className="grid gap-3 rounded-lg border bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">Search</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  className="bg-white pl-9"
                  placeholder="Description or reference"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
                <Filter className="h-3 w-3" /> Type
              </label>
              <Select
                className="bg-white"
                value={type}
                onChange={(event) => {
                  setType(event.target.value);
                  setPage(1);
                }}
              >
                {TYPES.map((item) => (
                  <option key={item || "all"} value={item}>
                    {item ? titleCase(item) : "All types"}
                  </option>
                ))}
              </Select>
            </div>
            {scopeAll && isAdmin ? (
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">User</label>
                <Select
                  className="bg-white"
                  value={userFilter}
                  onChange={(event) => {
                    setUserFilter(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All users</option>
                  {(allWallets.data?.items ?? []).map((item) => (
                    <option key={item.user_id} value={item.user_id}>
                      {item.profiles?.full_name || item.profiles?.email || item.user_id}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <div className="space-y-1">
              <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
                <CalendarDays className="h-3 w-3" /> From
              </label>
              <Input
                className="bg-white"
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1">
              <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
                <CalendarDays className="h-3 w-3" /> To
              </label>
              <Input
                className="bg-white"
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-5">
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="h-4 w-4" /> Reset filters
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {txApi.loading && !txApi.data ? (
            <TableSkeleton />
          ) : txApi.error && !txApi.data ? (
            <ErrorState error={txApi.error} onRetry={txApi.refetch} />
          ) : !txApi.data || txApi.data.items.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="No transactions"
              description="Wallet credits, call reserves and settlements will appear here."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    {scopeAll ? <TableHead>User</TableHead> : null}
                    <TableHead>Type</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Balance after</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {txApi.data.items.map((tx) => {
                    const positive = tx.amount > 0;
                    return (
                      <TableRow key={tx.id}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {formatDate(tx.created_at)}
                        </TableCell>
                        {scopeAll ? (
                          <TableCell className="max-w-[160px] truncate text-xs">
                            {userMap.get(tx.user_id) ?? tx.user_id}
                          </TableCell>
                        ) : null}
                        <TableCell>
                          <Badge variant={TYPE_VARIANT[tx.transaction_type] ?? "default"}>
                            {titleCase(tx.transaction_type)}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[240px] text-sm text-slate-700">
                          {truncate(tx.description, 60)}
                        </TableCell>
                        <TableCell className="max-w-[140px] truncate font-mono text-[10px] text-slate-500">
                          {tx.reference_id ?? "—"}
                        </TableCell>
                        <TableCell
                          className={`whitespace-nowrap text-right font-semibold ${
                            positive ? "text-emerald-600" : "text-rose-600"
                          }`}
                        >
                          {positive ? "+" : ""}
                          {formatCurrency(tx.amount, tx.currency)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-xs">
                          {formatCurrency(tx.balance_after, tx.currency)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <Pagination
                page={txApi.data.page}
                pageSize={txApi.data.pageSize}
                total={txApi.data.total}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
