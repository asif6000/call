"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AudioLines, Lock, Mail, PhoneCall, MessageSquare, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SetupRequired } from "@/components/setup-required";
import { supabaseConfigured } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!supabaseConfigured) return <SetupRequired />;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setSubmitting(false);
      setError("Supabase is not configured");
      return;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSubmitting(false);
    if (signInError) {
      setError(signInError.message);
      return;
    }
    toast.success("Signed in");
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen bg-slate-950">
      <section className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-950 p-12 text-white lg:flex">
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-32 h-96 w-96 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur">
            <AudioLines className="h-6 w-6" />
          </div>
          <div>
            <p className="text-lg font-semibold">AVA</p>
            <p className="text-xs text-indigo-200">Bangla AI Calling Agent</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <h1 className="text-4xl font-semibold leading-tight">
            Send an SMS. Deliver a natural Bangla voice call.
          </h1>
          <p className="mt-4 text-indigo-100/80">
            Consent-gated automated notifications with AI text-to-speech, authorized telephony,
            wallet billing and a complete audit trail.
          </p>
          <div className="mt-8 space-y-4">
            {[
              { icon: MessageSquare, text: "Verified inbound SMS commands from allowlisted senders" },
              { icon: PhoneCall, text: "Single-recipient outbound AI voice calls" },
              { icon: ShieldCheck, text: "Consent, opt-out and Do Not Call enforcement" },
            ].map((item) => (
              <div key={item.text} className="flex items-center gap-3 text-sm text-indigo-100">
                <div className="rounded-lg bg-white/10 p-2">
                  <item.icon className="h-4 w-4" />
                </div>
                {item.text}
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-indigo-200/70">
          Authorized automated notifications only. No spoofing, no unsolicited calling.
        </p>
      </section>

      <section className="flex w-full items-center justify-center bg-slate-50 p-6 lg:w-1/2">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="rounded-xl bg-indigo-600 p-2.5 text-white">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold text-slate-900">AVA</p>
              <p className="text-xs text-muted-foreground">Bangla AI Calling Agent</p>
            </div>
          </div>

          <div className="rounded-2xl border bg-white p-8 shadow-sm">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Use the administrator account created by the seed script.
            </p>

            <form onSubmit={onSubmit} className="mt-6 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email address</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    className="pl-9"
                    placeholder="admin@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    className="pl-9"
                    placeholder="••••••••"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
              </div>

              {error ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {error}
                </div>
              ) : null}

              <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                {submitting ? "Signing in…" : "Sign in to dashboard"}
              </Button>
            </form>

            <p className="mt-6 text-center text-xs text-muted-foreground">
              Public sign-up is disabled. Create users from Supabase Auth or run{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">npm run seed</code>.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
