"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldBan,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { MeResponse } from "@/lib/types";
import { formatDate } from "@/lib/utils";

interface BlockedNumber {
  id: string;
  phone_number: string;
  reason: string | null;
  blocked_by: string | null;
  created_at: string;
}

export default function BlockedNumbersPage() {
  const me = useApi<MeResponse>("/api/me");
  const isAdmin = me.data?.role === "admin";
  const blockedApi = useApi<{ items: BlockedNumber[] }>(
    isAdmin ? "/api/blocked-numbers" : null,
  );

  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [unblockTarget, setUnblockTarget] = useState<BlockedNumber | null>(null);
  const [unblocking, setUnblocking] = useState(false);

  const items = useMemo(() => {
    const list = blockedApi.data?.items ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (item) =>
        item.phone_number.toLowerCase().includes(term) ||
        (item.reason ?? "").toLowerCase().includes(term),
    );
  }, [blockedApi.data, search]);

  async function block() {
    if (!phone.trim()) {
      toast.error("Phone number is required");
      return;
    }
    if (reason.trim().length < 2) {
      toast.error("Add a reason for the block");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/blocked-numbers", {
        method: "POST",
        body: JSON.stringify({ phone_number: phone.trim(), reason: reason.trim() }),
      });
      toast.success("Number blocked. Consent was revoked.");
      setAddOpen(false);
      setPhone("");
      setReason("");
      await blockedApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function unblock() {
    if (!unblockTarget) return;
    setUnblocking(true);
    try {
      await apiFetch(`/api/blocked-numbers/${unblockTarget.id}`, { method: "DELETE" });
      toast.success("Number removed from the Do Not Call list");
      setUnblockTarget(null);
      await blockedApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setUnblocking(false);
    }
  }

  if (!me.loading && !isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Do Not Call List"
          description="Global blocklist for recipients who must never be called."
        />
        <Card>
          <CardContent className="flex min-h-[240px] flex-col items-center justify-center gap-3 p-8 text-center">
            <span className="rounded-full bg-slate-100 p-3 text-slate-500">
              <Lock className="h-6 w-6" />
            </span>
            <div>
              <p className="font-medium text-slate-900">Administrator access required</p>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                The Do Not Call list is managed by administrators. Contact your workspace admin to
                block or unblock a number.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Do Not Call List"
        description="Global blocklist. Blocked numbers are never called anywhere in the workspace."
        actions={
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" /> Block Number
          </Button>
        }
      />

      <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Blocking a number immediately revokes recorded consent. Removing a number from this list
          does <span className="font-semibold">not</span> restore consent — documented consent must
          be recorded again from the contact.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Blocked numbers</p>
              <p className="mt-1 text-2xl font-semibold">
                {blockedApi.data?.items.length ?? 0}
              </p>
            </div>
            <span className="rounded-full bg-rose-50 p-2 text-rose-600">
              <ShieldBan className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Scope</p>
              <p className="mt-1 text-sm font-medium">Workspace-wide</p>
            </div>
            <span className="rounded-full bg-indigo-50 p-2 text-indigo-600">
              <ShieldCheck className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Enforcement</p>
              <p className="mt-1 text-sm font-medium">Before reserve &amp; dial</p>
            </div>
            <span className="rounded-full bg-amber-50 p-2 text-amber-600">
              <ShieldBan className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Blocked numbers</CardTitle>
            <CardDescription>Newest blocks first.</CardDescription>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search number or reason"
              className="pl-9 sm:w-64"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {blockedApi.loading && !blockedApi.data ? (
            <TableSkeleton rows={4} />
          ) : blockedApi.error && !blockedApi.data ? (
            <ErrorState error={blockedApi.error} onRetry={blockedApi.refetch} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={ShieldBan}
              title={search ? "No matching numbers" : "No blocked numbers"}
              description={
                search
                  ? "Try a different search term."
                  : "Numbers added here cannot be called by anyone in the workspace."
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Blocked</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {item.phone_number}
                    </TableCell>
                    <TableCell className="max-w-[420px] text-sm">{item.reason || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDate(item.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setUnblockTarget(item)}
                      >
                        <Unlock className="h-3.5 w-3.5" /> Unblock
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Block a number</DialogTitle>
            <DialogDescription>
              This adds the recipient to the global Do Not Call list and revokes consent
              immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="block-phone">Mobile number</Label>
              <Input
                id="block-phone"
                inputMode="tel"
                placeholder="+8801812345678"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="block-reason">Reason</Label>
              <Textarea
                id="block-reason"
                rows={3}
                placeholder="Recipient requested no further calls (STOP)"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void block()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldBan className="h-4 w-4" />}
              Block number
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(unblockTarget)}
        onOpenChange={(open) => !open && setUnblockTarget(null)}
        title="Remove from Do Not Call list?"
        description={`${unblockTarget?.phone_number ?? "This number"} can appear in call requests again, but consent must be recorded separately before any call is allowed.`}
        confirmLabel="Unblock number"
        loading={unblocking}
        onConfirm={() => void unblock()}
      />
    </div>
  );
}
