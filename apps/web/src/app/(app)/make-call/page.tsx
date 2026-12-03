"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  Clock3,
  Download,
  Info,
  Loader2,
  PhoneCall,
  Play,
  ShieldCheck,
  Sparkles,
  Wallet,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApi, useDebouncedValue } from "@/lib/hooks";
import { apiBlob, apiFetch } from "@/lib/api";
import type { SettingsResponse, VoiceOption } from "@/lib/types";
import { formatCurrency, formatDuration } from "@/lib/utils";

interface VoiceResponse {
  voices: VoiceOption[];
  provider: { name: string; configured: boolean; is_mock: boolean };
}

interface EstimateResponse {
  speechSeconds: number;
  totalSeconds: number;
  charCount: number;
  estimated_cost: number;
  rate_per_minute: number;
  currency: string;
  wallet_balance: number;
  rate_configured: boolean;
  max_message_chars: number;
}

interface CallResponse {
  call: { id: string; status: string; recipient_number: string; created_at: string };
  estimate: {
    speechSeconds: number;
    totalSeconds: number;
    estimatedCost: number;
    ratePerMinute: number;
    currency: string;
  };
  duplicate: boolean;
}

export default function MakeCallPage() {
  const voices = useApi<VoiceResponse>("/api/voices");
  const settings = useApi<SettingsResponse>("/api/settings");

  const [recipient, setRecipient] = useState("");
  const [message, setMessage] = useState("");
  const [language, setLanguage] = useState<"bn" | "en">("bn");
  const [voiceId, setVoiceId] = useState("");
  const [speed, setSpeed] = useState(1);
  const [consent, setConsent] = useState(false);
  const [estimate, setEstimate] = useState<EstimateResponse | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMeta, setAudioMeta] = useState<{ duration?: string; provider?: string } | null>(null);
  const [generating, setGenerating] = useState<"preview" | "generate" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [calling, setCalling] = useState(false);
  const [result, setResult] = useState<CallResponse | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const debouncedMessage = useDebouncedValue(message, 450);

  const availableVoices = useMemo(
    () => (voices.data?.voices ?? []).filter((voice) => voice.language === language),
    [voices.data, language],
  );

  useEffect(() => {
    if (!settings.data || availableVoices.length === 0) return;
    const current = availableVoices.find((voice) => voice.id === voiceId);
    if (!current) {
      const preferred = language === "bn" ? settings.data.settings["voice.default_bn"] : settings.data.settings["voice.default_en"];
      const fallback = availableVoices.find((voice) => voice.id === preferred) ?? availableVoices[0];
      if (fallback) setVoiceId(fallback.id);
    }
  }, [availableVoices, language, settings.data, voiceId]);

  useEffect(() => {
    setConsent(false);
  }, [recipient]);

  useEffect(() => {
    if (!debouncedMessage.trim()) {
      setEstimate(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch<EstimateResponse>("/api/calls/estimate", {
        method: "POST",
        body: JSON.stringify({ message: debouncedMessage, language, speed }),
      })
        .then((data) => {
          if (!cancelled) setEstimate(data);
        })
        .catch(() => {
          if (!cancelled) setEstimate(null);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [debouncedMessage, language, speed]);

  useEffect(() => {
    return () => {
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  function setAudio(url: string) {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = url.startsWith("blob:") ? url : null;
    setAudioUrl(url);
  }

  async function previewAudio(mode: "preview" | "generate") {
    if (!message.trim()) {
      toast.error("Write a message first");
      return;
    }
    if (!voiceId) {
      toast.error("Select a voice");
      return;
    }
    setGenerating(mode);
    setCalling(false);
    try {
      if (mode === "preview") {
        const { blob, headers } = await apiBlob("/api/voice/preview", {
          method: "POST",
          body: JSON.stringify({
            text: message,
            language,
            voice_id: voiceId,
            speed,
            include_disclosure: true,
          }),
        });
        setAudio(URL.createObjectURL(blob));
        setAudioMeta({
          duration: headers.get("X-Audio-Duration") ?? undefined,
          provider: headers.get("X-TTS-Provider") ?? undefined,
        });
      } else {
        const data = await apiFetch<{
          audio_base64: string;
          mime_type: string;
          duration_seconds: number;
          provider: string;
        }>("/api/voice/generate", {
          method: "POST",
          body: JSON.stringify({
            text: message,
            language,
            voice_id: voiceId,
            speed,
            include_disclosure: true,
          }),
        });
        setAudio(`data:${data.mime_type};base64,${data.audio_base64}`);
        setAudioMeta({
          duration: String(data.duration_seconds),
          provider: data.provider,
        });
      }
      toast.success(mode === "preview" ? "Preview generated" : "Voice generated");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setGenerating(null);
    }
  }

  function validate(): string | null {
    if (!recipient.trim()) return "Recipient phone number is required";
    if (!/^(\+?880|0)1[3-9]\d{8}$/.test(recipient.replace(/[\s-]/g, ""))) {
      return "Enter a valid Bangladesh mobile number (e.g. 01812345678)";
    }
    if (!message.trim()) return "Voice message is required";
    if (estimate && message.length > estimate.max_message_chars) {
      return `Message exceeds ${estimate.max_message_chars} characters`;
    }
    if (!voiceId) return "Select a voice";
    if (!consent) return "Confirm documented recipient consent";
    return null;
  }

  function openConfirmation() {
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }
    setConfirmOpen(true);
  }

  async function submitCall() {
    setSubmitting(true);
    try {
      const data = await apiFetch<CallResponse>("/api/calls", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          recipient_number: recipient,
          message,
          language,
          voice_id: voiceId,
          speed,
          consent_confirmed: true,
        }),
      });
      setResult(data);
      setConfirmOpen(false);
      toast.success(data.duplicate ? "Existing call request returned" : "Call request queued");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const provider = voices.data?.provider;
  const mockTts = provider?.is_mock;
  const voice = availableVoices.find((item) => item.id === voiceId);
  const messageChars = Array.from(message).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Make Voice Call"
        description="Generate a natural AI voice message and place one consent-gated outbound call through the configured telephony provider."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/calls">Call History</Link>
          </Button>
        }
      />

      {!voices.loading && provider && !provider.configured ? (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">TTS provider is not configured</p>
            <p>Voice generation and calls are unavailable until TTS credentials are set.</p>
          </div>
        </div>
      ) : null}

      {mockTts ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Mock TTS is active</p>
            <p>
              The preview is an audible placeholder, not synthesized speech. Configure Azure or a
              generic TTS provider for real Bangla speech.
            </p>
          </div>
        </div>
      ) : null}

      {result ? (
        <Card className="border-emerald-200 bg-emerald-50/60">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
              <div>
                <p className="font-medium text-emerald-900">Call request queued</p>
                <p className="text-sm text-emerald-800">
                  {result.call.recipient_number} · Call ID {result.call.id.slice(0, 8)} · Status{" "}
                  {result.call.status}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link href={`/calls?highlight=${result.call.id}`}>View call</Link>
              </Button>
              <Button size="sm" variant="outline" onClick={() => setResult(null)}>
                New call
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Recipient & Message</CardTitle>
              <CardDescription>One recipient per call request.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-[130px_1fr]">
                <div className="space-y-2">
                  <Label htmlFor="country">Country code</Label>
                  <Select id="country" value="+880" disabled>
                    <option value="+880">🇧🇩 +880</option>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="recipient">Recipient mobile number</Label>
                  <Input
                    id="recipient"
                    inputMode="tel"
                    placeholder="01812345678 or +8801812345678"
                    value={recipient}
                    onChange={(event) => setRecipient(event.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="language">Language</Label>
                  <Select
                    id="language"
                    value={language}
                    onChange={(event) => {
                      setLanguage(event.target.value as "bn" | "en");
                      setVoiceId("");
                    }}
                  >
                    <option value="bn">বাংলা (Bangla)</option>
                    <option value="en">English</option>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="voice">AI voice</Label>
                  <Select
                    id="voice"
                    value={voiceId}
                    onChange={(event) => setVoiceId(event.target.value)}
                  >
                    {availableVoices.length === 0 ? (
                      <option value="">Loading voices…</option>
                    ) : null}
                    {availableVoices.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="message">Voice message</Label>
                  <span className="text-xs text-muted-foreground">
                    {messageChars} / {estimate?.max_message_chars ?? 1000}
                  </span>
                </div>
                <Textarea
                  id="message"
                  rows={6}
                  placeholder="আপনার পেমেন্ট আজ বাকি। অনুগ্রহ করে পেমেন্ট সম্পন্ন করুন।"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  The AI disclosure “আপনাকে একটি স্বয়ংক্রিয় AI ভয়েস কল করা হয়েছে।” is
                  automatically played before your message.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="speed">Speaking speed</Label>
                  <span className="text-xs font-medium text-slate-600">{speed.toFixed(2)}x</span>
                </div>
                <input
                  id="speed"
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={speed}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                  className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-indigo-600"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => void previewAudio("preview")}
                  disabled={generating !== null || !message.trim()}
                >
                  {generating === "preview" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Preview Audio
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void previewAudio("generate")}
                  disabled={generating !== null || !message.trim()}
                >
                  {generating === "generate" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  Generate Voice
                </Button>
              </div>
            </CardContent>
          </Card>

          {audioUrl ? (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Audio Preview</CardTitle>
                  <CardDescription>
                    {audioMeta?.duration ? `${audioMeta.duration}s` : "Generated audio"}
                    {audioMeta?.provider ? ` · ${audioMeta.provider}` : ""}
                  </CardDescription>
                </div>
                {audioUrl.startsWith("data:") ? (
                  <Button variant="outline" size="sm" asChild>
                    <a href={audioUrl} download={`voicebridge-${Date.now()}.wav`}>
                      <Download className="h-4 w-4" /> Download
                    </a>
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent>
                <audio controls src={audioUrl} className="w-full" />
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Call Summary</CardTitle>
              <CardDescription>Estimated from your configured provider pricing.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-slate-50 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Clock3 className="h-4 w-4" /> Speech duration
                  </span>
                  <span className="font-medium">
                    {estimate ? formatDuration(estimate.speechSeconds) : "—"}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <PhoneCall className="h-4 w-4" /> Total allowance
                  </span>
                  <span className="font-medium">
                    {estimate ? formatDuration(estimate.totalSeconds) : "—"}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Wallet className="h-4 w-4" /> Estimated cost
                  </span>
                  <span className="font-medium">
                    {estimate
                      ? estimate.rate_configured
                        ? formatCurrency(estimate.estimated_cost, estimate.currency)
                        : "Rate not configured"
                      : "—"}
                  </span>
                </div>
              </div>

              {estimate && !estimate.rate_configured ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    TELEPHONY_RATE_PER_MINUTE is not configured. Cost estimates and wallet holds are
                    zero until you enter your real provider rate.
                  </span>
                </div>
              ) : null}

              <div className="space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Recipient</span>
                  <span className="font-medium">{recipient || "—"}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Language</span>
                  <span className="font-medium">{language === "bn" ? "Bangla" : "English"}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Voice</span>
                  <span className="max-w-[60%] truncate text-right font-medium">
                    {voice?.name ?? "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Wallet</span>
                  <span className="font-medium">
                    {estimate ? formatCurrency(estimate.wallet_balance, estimate.currency) : "—"}
                  </span>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span>
                  <span className="flex items-center gap-1.5 font-medium text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" /> Recipient consent
                    confirmed
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    I confirm this recipient has given documented consent to receive automated
                    notifications and is not on the blocked list. This confirmation is stored as a
                    consent record.
                  </span>
                </span>
              </label>

              <Button
                size="lg"
                className="w-full"
                onClick={openConfirmation}
                disabled={calling || !consent || !recipient || !message}
              >
                <PhoneCall className="h-4 w-4" />
                Call Now
              </Button>

              <div className="flex items-start gap-2 text-xs text-muted-foreground">
                <AudioLines className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Audio is generated only when the call job starts. If generation fails, no call is
                  placed and the wallet hold is released.
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 text-xs leading-5 text-muted-foreground">
              <p className="mb-2 flex items-center gap-1.5 font-medium text-slate-700">
                <Badge variant="primary" className="text-[10px]">Policy</Badge> Authorized use only
              </p>
              This platform is for authorized automated notifications. It does not support caller-ID
              spoofing, unsolicited calling, or bypassing telecom restrictions. Recipients can opt out
              by sending <code className="rounded bg-slate-100 px-1">STOP</code> to the system SMS
              number.
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PhoneCall className="h-5 w-5 text-indigo-600" /> Confirm outbound AI call
            </DialogTitle>
            <DialogDescription>
              Review the details. Only one recipient will be called.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-lg border bg-slate-50 p-4 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Recipient</span>
              <span className="font-medium">{recipient}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Voice</span>
              <span className="max-w-[65%] truncate text-right font-medium">{voice?.name}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Estimated duration</span>
              <span className="font-medium">
                {estimate ? formatDuration(estimate.speechSeconds) : "—"}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Estimated cost</span>
              <span className="font-medium">
                {estimate
                  ? estimate.rate_configured
                    ? formatCurrency(estimate.estimated_cost, estimate.currency)
                    : "Provider rate not configured"
                  : "—"}
              </span>
            </div>
            <div className="border-t pt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Message</p>
              <p className="mt-1 whitespace-pre-wrap text-slate-800">{message}</p>
            </div>
            <div className="rounded-md bg-indigo-50 p-2.5 text-xs text-indigo-800">
              Disclosure will play first: “আপনাকে একটি স্বয়ংক্রিয় AI ভয়েস কল করা হয়েছে।”
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={() => void submitCall()} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
              {submitting ? "Queueing call…" : "Confirm & Call Now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
