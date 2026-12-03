"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  History,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldBan,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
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
import { StatusBadge } from "@/components/status-badge";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useApi, useDebouncedValue } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { Contact, MeResponse } from "@/lib/types";
import { formatCurrency, formatDate, formatDuration, truncate } from "@/lib/utils";

interface ContactForm {
  name: string;
  phone_number: string;
  notes: string;
  consent_confirmed: boolean;
}

const EMPTY_FORM: ContactForm = {
  name: "",
  phone_number: "",
  notes: "",
  consent_confirmed: false,
};

type PendingAction = { type: "revoke" | "block" | "delete"; contact: Contact } | null;

export default function ContactsPage() {
  const [search, setSearch] = useState("");
  const [consent, setConsent] = useState("");
  const debouncedSearch = useDebouncedValue(search, 350);
  const me = useApi<MeResponse>("/api/me");
  const currency = me.data?.wallet.currency ?? "USD";

  const path = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (consent) params.set("consent", consent);
    const query = params.toString();
    return `/api/contacts${query ? `?${query}` : ""}`;
  }, [debouncedSearch, consent]);

  const { data, loading, error, refetch } = useApi<{ items: Contact[] }>(path);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState<ContactForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const [historyContact, setHistoryContact] = useState<Contact | null>(null);
  const [historyCalls, setHistoryCalls] = useState<any[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  }

  function openEdit(contact: Contact) {
    setEditing(contact);
    setForm({
      name: contact.name,
      phone_number: contact.phone_number,
      notes: contact.notes ?? "",
      consent_confirmed: false,
    });
    setFormOpen(true);
  }

  async function saveContact() {
    if (!form.name.trim() || !form.phone_number.trim()) {
      toast.error("Name and phone number are required");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/contacts/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            name: form.name.trim(),
            phone_number: form.phone_number.trim(),
            notes: form.notes.trim() || null,
          }),
        });
        toast.success("Contact updated");
      } else {
        await apiFetch("/api/contacts", {
          method: "POST",
          body: JSON.stringify({
            name: form.name.trim(),
            phone_number: form.phone_number.trim(),
            notes: form.notes.trim() || undefined,
            consent_confirmed: form.consent_confirmed,
          }),
        });
        toast.success("Contact created");
      }
      setFormOpen(false);
      await refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function grantConsent(contact: Contact) {
    setActionLoading(contact.id);
    try {
      await apiFetch(`/api/contacts/${contact.id}/consent`, {
        method: "POST",
        body: JSON.stringify({ source: "admin_confirmation" }),
      });
      toast.success(`Consent recorded for ${contact.phone_number}`);
      await refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setActionLoading(null);
    }
  }

  async function runPendingAction() {
    if (!pending) return;
    setConfirmLoading(true);
    try {
      if (pending.type === "delete") {
        await apiFetch(`/api/contacts/${pending.contact.id}`, { method: "DELETE" });
        toast.success("Contact deleted");
      } else if (pending.type === "revoke") {
        await apiFetch(`/api/contacts/${pending.contact.id}/revoke-consent`, {
          method: "POST",
        });
        toast.success("Consent revoked");
      } else {
        await apiFetch(`/api/contacts/${pending.contact.id}/block`, {
          method: "POST",
          body: JSON.stringify({ reason: "Blocked from contact management" }),
        });
        toast.success("Number blocked and consent revoked");
      }
      setPending(null);
      await refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setConfirmLoading(false);
    }
  }

  async function openHistory(contact: Contact) {
    setHistoryContact(contact);
    setHistoryCalls(null);
    setHistoryLoading(true);
    try {
      const result = await apiFetch<{ items: any[] }>(`/api/contacts/${contact.id}/calls`);
      setHistoryCalls(result.items);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setHistoryLoading(false);
    }
  }

  const pendingCopy = {
    revoke: {
      title: "Revoke recipient consent?",
      description:
        "This contact will no longer be callable until documented consent is recorded again.",
      confirmLabel: "Revoke consent",
    },
    block: {
      title: "Block this number?",
      description:
        "The number will be added to the global Do Not Call list and consent will be revoked. No further calls can be placed.",
      confirmLabel: "Block number",
    },
    delete: {
      title: "Delete this contact?",
      description:
        "The contact record will be removed. Consent and call history records are retained separately.",
      confirmLabel: "Delete contact",
    },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        description="Recipients, documented consent status, previous calls and Do Not Call controls."
        actions={
          <Button size="sm" onClick={openAdd}>
            <UserPlus className="h-4 w-4" /> Add Contact
          </Button>
        }
      />

      <Card>
        <CardHeader className="gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-500" /> Contact book
            </CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Search name or phone"
                  className="pl-9 sm:w-72"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <Select
                value={consent}
                onChange={(event) => setConsent(event.target.value)}
                className="sm:w-40"
              >
                <option value="">All consent</option>
                <option value="granted">Granted</option>
                <option value="pending">Pending</option>
                <option value="revoked">Revoked</option>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading && !data ? (
            <TableSkeleton />
          ) : error && !data ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No contacts found"
              description="Add a recipient with documented consent before placing calls."
              action={
                <Button size="sm" onClick={openAdd}>
                  <Plus className="h-4 w-4" /> Add Contact
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead>Consent</TableHead>
                  <TableHead>Consent date</TableHead>
                  <TableHead>Last called</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((contact) => (
                  <TableRow key={contact.id}>
                    <TableCell className="font-medium">{contact.name}</TableCell>
                    <TableCell className="whitespace-nowrap">{contact.phone_number}</TableCell>
                    <TableCell>
                      <StatusBadge status={contact.consent_status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDate(contact.consent_timestamp)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDate(contact.last_called_at)}
                    </TableCell>
                    <TableCell className="max-w-[180px] text-xs text-slate-600">
                      {truncate(contact.notes, 40)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Call history"
                          onClick={() => void openHistory(contact)}
                        >
                          <History className="h-4 w-4" />
                        </Button>
                        {contact.consent_status === "granted" ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Revoke consent"
                            disabled={actionLoading === contact.id}
                            onClick={() => setPending({ type: "revoke", contact })}
                          >
                            <ShieldOff className="h-4 w-4 text-amber-600" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Record consent"
                            disabled={actionLoading === contact.id}
                            onClick={() => void grantConsent(contact)}
                          >
                            {actionLoading === contact.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-4 w-4 text-emerald-600" />
                            )}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit"
                          onClick={() => openEdit(contact)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Block number"
                          onClick={() => setPending({ type: "block", contact })}
                        >
                          <ShieldBan className="h-4 w-4 text-rose-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Delete"
                          onClick={() => setPending({ type: "delete", contact })}
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit contact" : "Add contact"}</DialogTitle>
            <DialogDescription>
              Store recipient details and documented consent. A number cannot be called without
              valid consent.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="contact-name">Full name</Label>
              <Input
                id="contact-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Customer name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-phone">Mobile number</Label>
              <Input
                id="contact-phone"
                inputMode="tel"
                value={form.phone_number}
                onChange={(event) => setForm({ ...form, phone_number: event.target.value })}
                placeholder="01812345678"
              />
              {editing ? (
                <p className="text-xs text-amber-700">
                  Changing the phone number resets consent to pending. Record consent again for the
                  new number.
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-notes">Notes (optional)</Label>
              <Textarea
                id="contact-notes"
                rows={3}
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
                placeholder="Reference, account number, consent context…"
              />
            </div>
            {!editing ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-indigo-600"
                  checked={form.consent_confirmed}
                  onChange={(event) =>
                    setForm({ ...form, consent_confirmed: event.target.checked })
                  }
                />
                <span>
                  <span className="font-medium">Documented consent is on file</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Creates a timestamped consent record. Do not check this without verifiable
                    recipient consent.
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void saveContact()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {editing ? "Save changes" : "Add contact"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(historyContact)}
        onOpenChange={(open) => !open && setHistoryContact(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Call history — {historyContact?.name}</DialogTitle>
            <DialogDescription>{historyContact?.phone_number}</DialogDescription>
          </DialogHeader>
          {historyLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading calls…
            </div>
          ) : !historyCalls || historyCalls.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No previous calls.</p>
          ) : (
            <div className="max-h-80 divide-y overflow-y-auto rounded-lg border">
              {historyCalls.map((call) => (
                <Link
                  key={call.id}
                  href={`/calls?highlight=${call.id}`}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="truncate">{truncate(call.message, 50)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDate(call.created_at)} ·{" "}
                      {formatDuration(call.call_logs?.[0]?.duration_seconds)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge status={call.status} />
                    <span className="text-xs text-muted-foreground">
                      {formatCurrency(
                        call.call_logs?.[0]?.actual_cost ?? call.actual_cost,
                        currency,
                      )}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending ? pendingCopy[pending.type].title : "Confirm action"}
        description={pending ? pendingCopy[pending.type].description : ""}
        confirmLabel={pending ? pendingCopy[pending.type].confirmLabel : "Confirm"}
        destructive={pending?.type !== "revoke"}
        loading={confirmLoading}
        onConfirm={() => void runPendingAction()}
      />
    </div>
  );
}
