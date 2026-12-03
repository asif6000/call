"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Coins,
  CreditCard,
  Info,
  Loader2,
  Plus,
  Users,
  Wallet as WalletIcon,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { MeResponse, Paginated, SettingsResponse, Wallet } from "@/lib/types";
import { formatCurrency, formatDate, titleCase } from "@/lib/utils";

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

export default function WalletPage() {
  const me = useApi<MeResponse>("/api/me");
  const walletApi = useApi<{ wallet: Wallet }>("/api/wallet");
  const settingsApi = useApi<SettingsResponse>("/api/settings");
  const txApi = useApi<Paginated<WalletTransaction>>("/api/wallet/transactions?page_size=8");
  const isAdmin = me.data?.role === "admin";
  const allWallets = useApi<{ items: AdminWallet[] }>(isAdmin ? "/api/wallet/all" : null);

  const wallet = walletApi.data?.wallet;
  const currency = wallet?.currency ?? "USD";
  const rate = settingsApi.data?.providers.telephony;

  const [topUpOpen, setTopUpOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const targetOptions = useMemo(() => {
    const options: Array<{ id: string; label: string }> = [];
    if (me.data?.profile) {
      options.push({
        id: me.data.profile.id,
        label: `${me.data.profile.full_name || me.data.profile.email || "My account"} (me)`,
      });
    }
    for (const item of allWallets.data?.items ?? []) {
      if (options.some((option) => option.id === item.user_id)) continue;
      options.push({
        id: item.user_id,
        label:
          item.profiles?.full_name ||
          item.profiles?.email ||
          `User ${item.user_id.slice(0, 8)}`,
      });
    }
    return options;
  }, [me.data, allWallets.data]);

  function openTopUp() {
    const selfId = me.data?.profile?.id ?? wallet?.user_id ?? "";
    setTargetUserId(selfId);
    setAmount("");
    setDescription("");
    setTopUpOpen(true);
  }

  async function submitTopUp() {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Enter a valid amount greater than zero");
      return;
    }
    if (description.trim().length < 3) {
      toast.error("Add a short description for the audit trail");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/wallet/topup", {
        method: "POST",
        body: JSON.stringify({
          amount: parsedAmount,
          description: description.trim(),
          user_id: targetUserId || undefined,
        }),
      });
      toast.success("Credit added to wallet");
      setTopUpOpen(false);
      await Promise.all([walletApi.refetch(), txApi.refetch(), allWallets.refetch()]);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (walletApi.loading && !walletApi.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Wallet" description="Prepaid calling balance and ledger." />
        <LoadingState label="Loading wallet…" />
      </div>
    );
  }

  if (walletApi.error && !walletApi.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Wallet" description="Prepaid calling balance and ledger." />
        <ErrorState error={walletApi.error} onRetry={walletApi.refetch} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Wallet"
        description="Prepaid balance used to reserve funds for calls and settle actual duration charges."
        actions={
          isAdmin ? (
            <Button size="sm" onClick={openTopUp}>
              <Plus className="h-4 w-4" /> Add Credit
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-700 p-6 text-white shadow-sm lg:col-span-2">
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
          <div className="absolute -bottom-16 right-16 h-40 w-40 rounded-full bg-white/5" />
          <div className="relative">
            <p className="flex items-center gap-2 text-sm text-indigo-100">
              <WalletIcon className="h-4 w-4" /> Available balance
            </p>
            <p className="mt-3 text-4xl font-semibold tracking-tight">
              {formatCurrency(wallet?.balance, currency)}
            </p>
            <p className="mt-1 text-xs text-indigo-200">
              {currency} · updated {formatDate(wallet?.updated_at)}
            </p>

            <div className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg bg-white/10 p-3 backdrop-blur">
                <p className="text-xs text-indigo-100">Call rate</p>
                <p className="mt-1 font-medium">
                  {rate?.rate_configured
                    ? `${formatCurrency(rate.rate_per_minute, rate.currency)} / minute`
                    : "Rate not configured"}
                </p>
              </div>
              <div className="rounded-lg bg-white/10 p-3 backdrop-blur">
                <p className="text-xs text-indigo-100">Billing model</p>
                <p className="mt-1 font-medium">Reserve at request · settle on completion</p>
              </div>
            </div>

            {isAdmin ? (
              <Button
                variant="secondary"
                size="sm"
                className="mt-5 bg-white text-indigo-700 hover:bg-indigo-50"
                onClick={openTopUp}
              >
                <Plus className="h-4 w-4" /> Add manual credit
              </Button>
            ) : (
              <p className="mt-5 text-xs text-indigo-200">
                Contact an administrator to top up this wallet.
              </p>
            )}
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Coins className="h-4 w-4 text-indigo-500" /> Wallet details
            </CardTitle>
            <CardDescription>Account and currency information.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Currency</span>
              <span className="font-medium">{currency}</span>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Wallet ID</span>
              <span className="font-mono text-xs">{wallet?.id?.slice(0, 8) ?? "—"}</span>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Billing</span>
              <Badge variant="success">Prepaid</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Rate status</span>
              <Badge variant={rate?.rate_configured ? "success" : "warning"}>
                {rate?.rate_configured ? "Configured" : "Not configured"}
              </Badge>
            </div>
            <p className="flex items-start gap-2 rounded-lg border bg-slate-50 p-3 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Manual credits are recorded for auditing. They are not payment-gateway charges.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Recent transactions</CardTitle>
            <CardDescription>Latest ledger activity for this wallet.</CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link href="/transactions">
              View all <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {txApi.loading && !txApi.data ? (
            <LoadingState />
          ) : txApi.error && !txApi.data ? (
            <ErrorState error={txApi.error} onRetry={txApi.refetch} />
          ) : !txApi.data || txApi.data.items.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              No wallet activity yet. Calls will reserve and settle funds here.
            </p>
          ) : (
            <div className="divide-y">
              {txApi.data.items.map((tx) => {
                const positive = tx.amount > 0;
                return (
                  <div key={tx.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          positive ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                        }`}
                      >
                        {positive ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {tx.description || titleCase(tx.transaction_type)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(tx.created_at)} · {titleCase(tx.transaction_type)}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`text-sm font-semibold ${
                          positive ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {positive ? "+" : ""}
                        {formatCurrency(tx.amount, tx.currency)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Balance {formatCurrency(tx.balance_after, tx.currency)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-500" /> All user wallets
            </CardTitle>
            <CardDescription>Administrator view across every wallet.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {allWallets.loading && !allWallets.data ? (
              <LoadingState />
            ) : allWallets.error && !allWallets.data ? (
              <ErrorState error={allWallets.error} onRetry={allWallets.refetch} />
            ) : !allWallets.data || allWallets.data.items.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">No wallets found.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Balance</TableHead>
                    <TableHead>Currency</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allWallets.data.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <p className="text-sm font-medium">
                          {item.profiles?.full_name || "Unnamed user"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.profiles?.email || item.user_id}
                        </p>
                      </TableCell>
                      <TableCell className="font-medium">
                        {formatCurrency(item.balance, item.currency)}
                      </TableCell>
                      <TableCell className="text-xs">{item.currency}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(item.updated_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setTargetUserId(item.user_id);
                            setAmount("");
                            setDescription("");
                            setTopUpOpen(true);
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Credit
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={topUpOpen} onOpenChange={setTopUpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add wallet credit</DialogTitle>
            <DialogDescription>
              Manual credit for testing or invoiced billing. Every credit is written to the ledger
              and audit log.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="topup-user">Credit wallet</Label>
              <Select
                id="topup-user"
                value={targetUserId}
                onChange={(event) => setTargetUserId(event.target.value)}
              >
                {targetOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="topup-amount">Amount ({currency})</Label>
              <Input
                id="topup-amount"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="50.00"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="topup-description">Description</Label>
              <Textarea
                id="topup-description"
                rows={2}
                placeholder="Invoice #1234 / pilot credit"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              This records a manual credit only. It does not charge a card or process a payment.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setTopUpOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void submitTopUp()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add credit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
