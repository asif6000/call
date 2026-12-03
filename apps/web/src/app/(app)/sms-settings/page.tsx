"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  MessageSquare,
  Plus,
  Radio,
  ShieldCheck,
  Trash2,
  Webhook,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
import { CopyButton } from "@/components/copy-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { MeResponse, SettingsResponse } from "@/lib/types";
import { formatDate } from "@/lib/utils";

interface AuthorizedSender {
  id: string;
  user_id: string;
  phone_number: string;
  label: string | null;
  is_active: boolean;
  created_at: string;
}

const EXAMPLE_COMMANDS = [
  {
    command: "CALL 01812345678 আপনার অর্ডার নিশ্চিত করা হয়েছে",
    description: "Place one AI voice call. The recipient must have documented consent.",
  },
  {
    command: "STOP",
    description: "Opt this sender/recipient out. The number is added to the Do Not Call list.",
  },
];

const WEBHOOK_SAMPLE = `POST /api/webhooks/sms/inbound
Content-Type: application/json
x-sms-timestamp: 1730000000
x-sms-signature: <hex-hmac-sha256>

{
  "id": "gateway-message-123",
  "from": "+8801812345678",
  "to": "+8801700000000",
  "text": "CALL 01912345678 আপনার অর্ডার নিশ্চিত হয়েছে",
  "timestamp": "2026-01-01T10:00:00Z"
}`;

const SIGNATURE_SAMPLE = `// rawBody must be the exact request body bytes
const timestamp = Math.floor(Date.now() / 1000).toString();
const signature = crypto
  .createHmac("sha256", process.env.SMS_WEBHOOK_SECRET)
  .update(\`\${timestamp}.\${rawBody}\`)
  .digest("hex");`;

export default function SmsSettingsPage() {
  const me = useApi<MeResponse>("/api/me");
  const settingsApi = useApi<SettingsResponse>("/api/settings");
  const sendersApi = useApi<{ items: AuthorizedSender[] }>("/api/senders");
  const isAdmin = me.data?.role === "admin";
  const maxChars = settingsApi.data?.settings["calls.max_message_chars"] ?? "500";

  const smsProvider = settingsApi.data?.providers.sms;
  const webhookUrl =
    smsProvider?.inbound_webhook ?? `${settingsApi.data?.environment.public_api_url ?? ""}/api/webhooks/sms/inbound`;

  const [addOpen, setAddOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [toggleLoading, setToggleLoading] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AuthorizedSender | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function addSender() {
    if (!phone.trim()) {
      toast.error("Phone number is required");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/senders", {
        method: "POST",
        body: JSON.stringify({
          phone_number: phone.trim(),
          label: label.trim() || undefined,
        }),
      });
      toast.success("Authorized sender added");
      setAddOpen(false);
      setPhone("");
      setLabel("");
      await sendersApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleSender(sender: AuthorizedSender, active: boolean) {
    setToggleLoading(sender.id);
    try {
      await apiFetch(`/api/senders/${sender.id}`, {
        method: "PUT",
        body: JSON.stringify({ is_active: active }),
      });
      toast.success(active ? "Sender enabled" : "Sender disabled");
      await sendersApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setToggleLoading(null);
    }
  }

  async function deleteSender() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/senders/${deleteTarget.id}`, { method: "DELETE" });
      toast.success("Authorized sender removed");
      setDeleteTarget(null);
      await sendersApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="SMS Gateway"
        description="Inbound webhook configuration, signature verification and the sender allowlist that can trigger calls."
        actions={
          isAdmin ? (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" /> Add Sender
            </Button>
          ) : null
        }
      />

      {settingsApi.loading && !settingsApi.data ? (
        <TableSkeleton rows={3} />
      ) : settingsApi.error && !settingsApi.data ? (
        <ErrorState error={settingsApi.error} onRetry={settingsApi.refetch} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Webhook className="h-4 w-4 text-indigo-500" /> Inbound webhook
                </CardTitle>
                <CardDescription>
                  Point your SMS gateway (or an automation such as a forwarding app) at this URL.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-lg border bg-slate-900 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <code className="break-all font-mono text-xs text-emerald-300">{webhookUrl}</code>
                    <CopyButton value={webhookUrl} />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Provider</p>
                    <p className="mt-1 flex items-center gap-2 text-sm font-medium">
                      <Radio className="h-3.5 w-3.5 text-indigo-500" />
                      {smsProvider?.provider ?? "—"}
                      <Badge variant={smsProvider?.configured ? "success" : "warning"}>
                        {smsProvider?.configured ? "Configured" : "Missing env"}
                      </Badge>
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      Signature verification
                    </p>
                    <p className="mt-1 flex items-center gap-2 text-sm font-medium">
                      {smsProvider?.signature_verification ? (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Enabled
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Disabled
                        </>
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Method</p>
                    <p className="mt-1 text-sm font-medium">POST · application/json</p>
                  </div>
                </div>
                {!smsProvider?.signature_verification ? (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    Unsigned inbound webhooks are only accepted in development with
                    SMS_ALLOW_UNSIGNED=true. Set SMS_WEBHOOK_SECRET before going live.
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-indigo-500" /> Command syntax
                </CardTitle>
                <CardDescription>Only these exact commands trigger actions.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {EXAMPLE_COMMANDS.map((item) => (
                  <div key={item.command} className="rounded-lg border p-3">
                    <code className="break-words rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
                      {item.command}
                    </code>
                    <p className="mt-2 text-xs text-muted-foreground">{item.description}</p>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">
                  Maximum message length: <span className="font-medium text-slate-700">{maxChars}</span>{" "}
                  characters. Messages without a valid command are stored and rejected.
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-indigo-500" /> Sender allowlist
              </CardTitle>
              <CardDescription>
                Only active numbers on this list can place calls by SMS. Adding a sender does not
                grant recipient consent.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {sendersApi.loading && !sendersApi.data ? (
                <TableSkeleton rows={3} />
              ) : sendersApi.error && !sendersApi.data ? (
                <ErrorState error={sendersApi.error} onRetry={sendersApi.refetch} />
              ) : !sendersApi.data || sendersApi.data.items.length === 0 ? (
                <EmptyState
                  icon={KeyRound}
                  title="No authorized senders"
                  description="Add the mobile number that will text CALL commands. Use E.164 or a local BD number."
                  action={
                    isAdmin ? (
                      <Button size="sm" onClick={() => setAddOpen(true)}>
                        <Plus className="h-4 w-4" /> Add Sender
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Mobile number</TableHead>
                      <TableHead>Label</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sendersApi.data.items.map((sender) => (
                      <TableRow key={sender.id}>
                        <TableCell className="font-mono text-xs font-medium">
                          {sender.phone_number}
                        </TableCell>
                        <TableCell>{sender.label || "—"}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Badge variant={sender.is_active ? "success" : "default"}>
                              {sender.is_active ? "Active" : "Disabled"}
                            </Badge>
                            {toggleLoading === sender.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(sender.created_at)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-3">
                            {isAdmin ? (
                              <Switch
                                checked={sender.is_active}
                                disabled={toggleLoading === sender.id}
                                onCheckedChange={(checked) => void toggleSender(sender, checked)}
                                aria-label={`Toggle ${sender.phone_number}`}
                              />
                            ) : null}
                            {isAdmin ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Remove sender"
                                onClick={() => setDeleteTarget(sender)}
                              >
                                <Trash2 className="h-4 w-4 text-rose-600" />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {!isAdmin ? (
            <p className="text-xs text-muted-foreground">
              Sender allowlist changes require an administrator account.
            </p>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Webhook contract</CardTitle>
              <CardDescription>
                The generic adapter accepts common field aliases. Sign the exact raw body.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-2">
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 text-[11px] leading-relaxed text-slate-100">
                {WEBHOOK_SAMPLE}
              </pre>
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  Signature header is{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">x-sms-signature</code>
                  , computed over{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                    timestamp.rawBody
                  </code>{" "}
                  with HMAC-SHA256. Replay window is 5 minutes.
                </p>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 text-[11px] leading-relaxed text-emerald-200">
                  {SIGNATURE_SAMPLE}
                </pre>
                <p className="flex items-start gap-2 rounded-lg border bg-slate-50 p-3 text-xs text-slate-600">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  Duplicate provider message IDs are acknowledged once and never place a second
                  call.
                </p>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add authorized sender</DialogTitle>
            <DialogDescription>
              Only this number will be able to trigger calls via SMS.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sender-phone">Mobile number</Label>
              <Input
                id="sender-phone"
                inputMode="tel"
                placeholder="+8801812345678"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sender-label">Label (optional)</Label>
              <Input
                id="sender-label"
                placeholder="Operations phone"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void addSender()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add sender
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Remove authorized sender?"
        description={`${deleteTarget?.phone_number ?? "This number"} will no longer be able to trigger calls by SMS.`}
        confirmLabel="Remove sender"
        destructive
        loading={deleting}
        onConfirm={() => void deleteSender()}
      />
    </div>
  );
}
