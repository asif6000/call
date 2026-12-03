"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  Mic2,
  Play,
  Save,
  SlidersHorizontal,
  Square,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiBlob, apiFetch } from "@/lib/api";
import type { MeResponse, SettingsResponse, VoiceOption } from "@/lib/types";
import { titleCase } from "@/lib/utils";

interface VoicesResponse {
  voices: VoiceOption[];
  provider: { name: string; configured: boolean; is_mock: boolean };
  output_format: string;
}

const DEFAULT_PREVIEW_TEXT =
  "আসসালামু আলাইকুম, এটি একটি নমুনা ভয়েস বার্তা। আপনার অর্ডারটি নিশ্চিত করা হয়েছে।";

export default function VoiceSettingsPage() {
  const me = useApi<MeResponse>("/api/me");
  const settingsApi = useApi<SettingsResponse>("/api/settings");
  const voicesApi = useApi<VoicesResponse>("/api/voices");
  const isAdmin = me.data?.role === "admin";

  const [bnVoice, setBnVoice] = useState("bn-BD-female");
  const [enVoice, setEnVoice] = useState("en-US-female");
  const [defaultSpeed, setDefaultSpeed] = useState("1");
  const [defaultsLoaded, setDefaultsLoaded] = useState(false);
  const [savingDefaults, setSavingDefaults] = useState(false);

  const [previewVoice, setPreviewVoice] = useState("bn-BD-female");
  const [previewText, setPreviewText] = useState(DEFAULT_PREVIEW_TEXT);
  const [previewSpeed, setPreviewSpeed] = useState(1);
  const [includeDisclosure, setIncludeDisclosure] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (defaultsLoaded || !settingsApi.data) return;
    const values = settingsApi.data.settings;
    setBnVoice(values["voice.default_bn"] ?? "bn-BD-female");
    setEnVoice(values["voice.default_en"] ?? "en-US-female");
    setDefaultSpeed(values["voice.default_speed"] ?? "1");
    setPreviewVoice(values["voice.default_bn"] ?? "bn-BD-female");
    setPreviewSpeed(Number(values["voice.default_speed"] ?? 1) || 1);
    setDefaultsLoaded(true);
  }, [settingsApi.data, defaultsLoaded]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const voices = voicesApi.data?.voices ?? [];
  const banglaVoices = voices.filter((voice) => voice.language === "bn");
  const englishVoices = voices.filter((voice) => voice.language === "en");
  const selectedVoice = useMemo(
    () => voices.find((voice) => voice.id === previewVoice),
    [voices, previewVoice],
  );

  function selectPreviewVoice(voiceId: string) {
    setPreviewVoice(voiceId);
    const voice = voices.find((item) => item.id === voiceId);
    if (voice?.language === "en" && previewText === DEFAULT_PREVIEW_TEXT) {
      setPreviewText("Hello, this is a sample voice message. Your order has been confirmed.");
    }
    if (voice?.language === "bn" && previewText.startsWith("Hello")) {
      setPreviewText(DEFAULT_PREVIEW_TEXT);
    }
  }

  async function saveDefaults() {
    const speed = Number(defaultSpeed);
    if (!Number.isFinite(speed) || speed < 0.5 || speed > 2) {
      toast.error("Default speed must be between 0.5 and 2.0");
      return;
    }
    setSavingDefaults(true);
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          settings: {
            "voice.default_bn": bnVoice,
            "voice.default_en": enVoice,
            "voice.default_speed": String(speed),
          },
        }),
      });
      toast.success("Voice defaults saved");
      await settingsApi.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingDefaults(false);
    }
  }

  async function generatePreview() {
    if (!previewText.trim()) {
      toast.error("Enter text to preview");
      return;
    }
    setGenerating(true);
    try {
      const { blob, headers } = await apiBlob("/api/voice/preview", {
        method: "POST",
        body: JSON.stringify({
          text: previewText.trim(),
          language: selectedVoice?.language ?? "bn",
          voice_id: previewVoice,
          speed: previewSpeed,
          include_disclosure: includeDisclosure,
        }),
      });
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      const duration = Number(headers.get("X-Audio-Duration"));
      setAudioDuration(Number.isFinite(duration) ? duration : null);
      setPlaying(false);
      toast.success("Preview audio generated");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGenerating(false);
    }
  }

  async function togglePlayback() {
    if (!audioUrl) return;
    if (!audioRef.current) {
      audioRef.current = new Audio(audioUrl);
      audioRef.current.onended = () => setPlaying(false);
    }
    if (playing) {
      audioRef.current.pause();
      setPlaying(false);
    } else {
      if (audioRef.current.src !== audioUrl) {
        audioRef.current.src = audioUrl;
      }
      try {
        await audioRef.current.play();
        setPlaying(true);
      } catch {
        toast.error("Your browser could not play the preview audio");
      }
    }
  }

  if (settingsApi.error && !settingsApi.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Voice Settings" description="Voice defaults and preview audio." />
        <ErrorState error={settingsApi.error} onRetry={settingsApi.refetch} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voice Settings"
        description="Choose Bangla and English voices, default speed, and preview the exact AI speech used on calls."
        actions={
          isAdmin ? (
            <Button size="sm" onClick={() => void saveDefaults()} disabled={savingDefaults}>
              {savingDefaults ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save defaults
            </Button>
          ) : null
        }
      />

      <Card className="border-indigo-200 bg-indigo-50/60">
        <CardContent className="flex items-start gap-3 p-4 text-sm text-indigo-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Every call automatically begins with the mandatory AI disclosure in Bangla before the
            message is played. Voice changes affect future calls only.
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-indigo-500" /> Voice defaults
            </CardTitle>
            <CardDescription>
              Applied when a call request does not specify a voice. Only administrators can change
              these values.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {settingsApi.loading && !settingsApi.data ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading settings…
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="default-bn">Default Bangla voice</Label>
                    <Select
                      id="default-bn"
                      value={bnVoice}
                      disabled={!isAdmin}
                      onChange={(event) => setBnVoice(event.target.value)}
                    >
                      {banglaVoices.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.name} ({voice.provider})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="default-en">Default English voice</Label>
                    <Select
                      id="default-en"
                      value={enVoice}
                      disabled={!isAdmin}
                      onChange={(event) => setEnVoice(event.target.value)}
                    >
                      {englishVoices.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.name} ({voice.provider})
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="default-speed">Default speaking speed</Label>
                    <span className="text-sm font-medium text-indigo-600">{defaultSpeed}×</span>
                  </div>
                  <input
                    id="default-speed"
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.05"
                    value={defaultSpeed}
                    disabled={!isAdmin}
                    onChange={(event) => setDefaultSpeed(event.target.value)}
                    className="w-full accent-indigo-600 disabled:opacity-50"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>0.5× slower</span>
                    <span>1.0× normal</span>
                    <span>2.0× faster</span>
                  </div>
                </div>

                {!isAdmin ? (
                  <div className="flex items-start gap-2 rounded-lg border bg-slate-50 p-3 text-xs text-slate-600">
                    <Lock className="mt-0.5 h-3.5 w-3.5" />
                    Default voices can only be changed by an administrator. You can still generate
                    previews below.
                  </div>
                ) : null}

                <div className="flex items-center justify-between rounded-lg border p-3 text-xs text-slate-600">
                  <span className="flex items-center gap-2">
                    <Mic2 className="h-4 w-4 text-indigo-500" />
                    TTS provider
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge variant={voicesApi.data?.provider.is_mock ? "warning" : "success"}>
                      {voicesApi.data?.provider.name ?? "—"}
                    </Badge>
                    <span>{voicesApi.data?.output_format ?? "audio/wav"}</span>
                  </span>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Volume2 className="h-4 w-4 text-indigo-500" /> Preview call audio
            </CardTitle>
            <CardDescription>
              Generates the same disclosure and message pipeline used for live calls.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="preview-voice">Voice</Label>
              <Select
                id="preview-voice"
                value={previewVoice}
                onChange={(event) => selectPreviewVoice(event.target.value)}
              >
                <optgroup label="Bangla">
                  {banglaVoices.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="English">
                  {englishVoices.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.name}
                    </option>
                  ))}
                </optgroup>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="preview-text">Preview message</Label>
              <Textarea
                id="preview-text"
                rows={3}
                maxLength={2000}
                value={previewText}
                onChange={(event) => setPreviewText(event.target.value)}
              />
              <p className="text-right text-[11px] text-muted-foreground">
                {previewText.length} / 2000
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="preview-speed">Speed</Label>
                <span className="font-medium">{previewSpeed.toFixed(2)}×</span>
              </div>
              <input
                id="preview-speed"
                type="range"
                min="0.5"
                max="2"
                step="0.05"
                value={previewSpeed}
                onChange={(event) => setPreviewSpeed(Number(event.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>

            <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
              <span>
                <span className="font-medium">Include AI disclosure</span>
                <span className="block text-xs text-muted-foreground">
                  Always applied to real calls
                </span>
              </span>
              <Switch
                checked={includeDisclosure}
                onCheckedChange={setIncludeDisclosure}
                aria-label="Include AI disclosure"
              />
            </label>

            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={() => void generatePreview()}
                disabled={generating || !previewText.trim()}
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic2 className="h-4 w-4" />}
                Generate preview
              </Button>
              <Button
                variant="outline"
                onClick={() => void togglePlayback()}
                disabled={!audioUrl}
                className="min-w-[92px]"
              >
                {playing ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {playing ? "Stop" : "Play"}
              </Button>
            </div>

            {audioUrl ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  Audio ready
                  {audioDuration ? ` · ~${audioDuration.toFixed(1)}s` : ""}
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Available voices</CardTitle>
          <CardDescription>Voices exposed by the configured TTS provider.</CardDescription>
        </CardHeader>
        <CardContent>
          {voicesApi.loading && !voicesApi.data ? (
            <TableSkeleton rows={3} />
          ) : voicesApi.error && !voicesApi.data ? (
            <ErrorState error={voicesApi.error} onRetry={voicesApi.refetch} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {voices.map((voice) => (
                <button
                  key={voice.id}
                  onClick={() => selectPreviewVoice(voice.id)}
                  className={`rounded-lg border p-3 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 ${
                    previewVoice === voice.id ? "border-indigo-400 bg-indigo-50/50" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{voice.name}</span>
                    <Badge variant={voice.available ? "success" : "danger"}>
                      {voice.available ? "Available" : "Unavailable"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {voice.language === "bn" ? "Bangla" : "English"} · {titleCase(voice.gender)} ·{" "}
                    {voice.provider}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-slate-400">{voice.id}</p>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
