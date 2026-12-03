"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Mic2,
  PhoneOutgoing,
  Save,
  Server,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ErrorState, LoadingState } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { MeResponse, SettingsResponse } from "@/lib/types";
import { titleCase } from "@/lib/utils";

const EDITABLE_KEYS = [
  "system.organization_name",
  "system.support_email",
  "calls.max_message_chars",
  "voice.chars_per_second",
];

const LINKS = [
  {
    href: "/voice-settings",
    title: "Voice",
    description: "Bangla/English voices, speed and previews",
    icon: Mic2,
  },
  {
    href: "/sms-settings",
    title: "SMS Gateway",
    description: "Inbound webhook and sender allowlist",
    icon: MessageSquare,
  },
  {
    href: "/telephony-settings",
    title: "Telephony",
    description: "Provider, caller ID and call rate",
    icon: PhoneOutgoing,
  },
];

export default function SettingsPage() {
  const me = useApi<MeResponse>("/api/me");
  const settingsApi = useApi<SettingsResponse>("/api/settings");
  const isAdmin = me.data?.role === "admin";

  const [form, setForm] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (loaded || !settingsApi.data) return;
    const values = settingsApi.data.settings;
    setForm(Object.fromEntries(EDITABLE_KEYS.map((key) => [key, values[key] ?? ""])));
    setLoaded(true);
  }, [settingsApi.data, loaded]);

  async function save() {
    const maxChars = Number(form["calls.max_message_chars"]);
    const charsPerSecond = Number(form["voice.chars_per_second"]);
    if (!Number.isInteger(maxChars) || maxChars < 20 || maxChars > 2000) {
      toast.error("Maximum message length must be a whole number between 20 and 2000");
      return;
    }
    if (!Number.isFinite(charsPerSecond) || charsPerSecond < 4 || charsPerSecond > 40) {
      toast.error("Characters per second must be between 4 and 40");
      return;
    }
    const email = form["system.support_email"] ?? "";
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      toast.error("Support email is not valid");
      return;
    }
    if (!form["system.organization_name"]?.trim()) {
      toast.error("Organization name is required");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          settings: Object.fromEntries(
            EDITABLE_KEYS.map((key) => [key, String(form[key] ?? "").trim()]),
          ),
        }),
      });
      toast.success("Settings saved");
      await settingsApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (settingsApi.loading && !settingsApi.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" description="Workspace configuration and system health." />
        <LoadingState label="Loading settings…" />
      </div>
    );
  }

  if (settingsApi.error && !settingsApi.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" description="Workspace configuration and system health." />
        <ErrorState error={settingsApi.error} onRetry={settingsApi.refetch} />
      </div>
    );
  }

  const data = settingsApi.data!;
  const providers = [
    { label: "SMS provider", value: data.providers.sms },
    { label: "TTS provider", value: data.providers.tts },
    { label: "Telephony provider", value: data.providers.telephony },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Workspace identity, estimation limits, provider health and account details."
        actions={
          isAdmin ? (
            <Button size="sm" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save settings
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-indigo-500" /> Organization
            </CardTitle>
            <CardDescription>
              Displayed in the workspace and used on support and audit records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="org-name">Organization name</Label>
                <Input
                  id="org-name"
                  value={form["system.organization_name"] ?? ""}
                  disabled={!isAdmin}
                  onChange={(event) =>
                    setForm({ ...form, "system.organization_name": event.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="support-email">Support email</Label>
                <Input
                  id="support-email"
                  type="email"
                  placeholder="support@example.com"
                  value={form["system.support_email"] ?? ""}
                  disabled={!isAdmin}
                  onChange={(event) =>
                    setForm({ ...form, "system.support_email": event.target.value })
                  }
                />
              </div>
            </div>

            <div className="rounded-lg border p-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                <Server className="h-4 w-4 text-indigo-500" /> Call estimation
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="max-chars">Maximum message length</Label>
                  <Input
                    id="max-chars"
                    type="number"
                    min={20}
                    max={2000}
                    value={form["calls.max_message_chars"] ?? ""}
                    disabled={!isAdmin}
                    onChange={(event) =>
                      setForm({ ...form, "calls.max_message_chars": event.target.value })
                    }
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Applied to new CALL messages and dashboard call requests.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="chars-per-second">Characters per second</Label>
                  <Input
                    id="chars-per-second"
                    type="number"
                    min={4}
                    max={40}
                    step={0.5}
                    value={form["voice.chars_per_second"] ?? ""}
                    disabled={!isAdmin}
                    onChange={(event) =>
                      setForm({ ...form, "voice.chars_per_second": event.target.value })
                    }
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Used to estimate call duration and reserve wallet funds.
                  </p>
                </div>
              </div>
            </div>

            {!isAdmin ? (
              <p className="flex items-start gap-2 rounded-lg border bg-slate-50 p-3 text-xs text-slate-600">
                <Lock className="mt-0.5 h-3.5 w-3.5" />
                Settings are read-only for operators. Ask an administrator to make changes.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="h-4 w-4 text-indigo-500" /> Account
            </CardTitle>
            <CardDescription>Signed-in profile and role.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-3 rounded-lg border p-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                <UserRound className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {me.data?.profile?.full_name || "Unnamed user"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {me.data?.profile?.email ?? "—"}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Role</span>
              <Badge variant={isAdmin ? "primary" : "default"}>
                {titleCase(me.data?.role)}
              </Badge>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-muted-foreground">Currency</span>
              <span className="font-medium">{me.data?.wallet.currency ?? "—"}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Auth</span>
              <span className="flex items-center gap-1 text-xs text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Supabase
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Provider health</CardTitle>
          <CardDescription>
            Missing environment variables must be set on the API deployment, then the service
            restarted.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {providers.map((provider) => (
            <div key={provider.label} className="rounded-lg border p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{provider.label}</p>
                <Badge variant={provider.value.configured ? "success" : "warning"}>
                  {provider.value.configured ? "Configured" : "Missing env"}
                </Badge>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {provider.value.provider}
              </p>
              {provider.value.missing.length > 0 ? (
                <p className="mt-2 flex items-start gap-1 text-[11px] text-amber-700">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  {provider.value.missing.join(", ")}
                </p>
              ) : (
                <p className="mt-2 flex items-center gap-1 text-[11px] text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" /> No missing variables
                </p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        {LINKS.map((link) => {
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              className="group rounded-xl border bg-white p-4 shadow-sm transition-colors hover:border-indigo-300 hover:bg-indigo-50/40"
            >
              <div className="flex items-center justify-between">
                <span className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
                  <Icon className="h-4 w-4" />
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5" />
              </div>
              <p className="mt-3 text-sm font-medium">{link.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{link.description}</p>
            </Link>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-indigo-500" /> Environment
          </CardTitle>
          <CardDescription>Runtime endpoints used by the dashboard and webhooks.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="rounded-lg border p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Environment</p>
            <p className="mt-1 font-medium">{data.environment.node_env}</p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Queue driver</p>
            <p className="mt-1 font-medium">{data.environment.queue_driver}</p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Public API</p>
            <p className="mt-1 truncate font-mono text-xs">{data.environment.public_api_url}</p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Web app</p>
            <p className="mt-1 truncate font-mono text-xs">{data.environment.web_app_url}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
