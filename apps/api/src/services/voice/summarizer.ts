import { config } from "../../config";
import { logger } from "../../lib/logger";
import { SUMMARY_SYSTEM_PROMPT } from "./instructions";

export interface CallSummary {
  summary: string;
  outcome: "interested" | "not_interested" | "callback_requested" | "no_decision" | "do_not_call";
  interest: string;
  follow_up: string;
  unresolved: string[];
}

const OUTCOMES = new Set([
  "interested",
  "not_interested",
  "callback_requested",
  "no_decision",
  "do_not_call",
]);

export function parseSummary(text: string): CallSummary | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (typeof parsed.summary !== "string" || !OUTCOMES.has(parsed.outcome)) return null;
    return {
      summary: String(parsed.summary),
      outcome: parsed.outcome,
      interest: typeof parsed.interest === "string" ? parsed.interest : "",
      follow_up: typeof parsed.follow_up === "string" ? parsed.follow_up : "",
      unresolved: Array.isArray(parsed.unresolved)
        ? parsed.unresolved.map(String).slice(0, 10)
        : [],
    };
  } catch {
    return null;
  }
}

async function chatCompletion(
  url: string,
  apiKey: string,
  model: string,
  transcript: string,
): Promise<string> {
  const response = await fetch(`${url.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: SUMMARY_SYSTEM_PROMPT },
        { role: "user", content: `ট্রান্সক্রিপ্ট:\n${transcript}` },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`${response.status} ${await response.text().catch(() => "")}`.slice(0, 300));
  }
  const data = (await response.json()) as any;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("Empty completion");
  return content;
}

/** Generate the post-call Bangla summary. OpenAI first, OpenRouter as fallback. */
export async function summarizeTranscript(
  transcript: { role: "agent" | "customer"; content: string }[],
): Promise<CallSummary | null> {
  const body = transcript
    .map((turn) => `${turn.role === "agent" ? "AI" : "কাস্টমার"}: ${turn.content}`)
    .join("\n");
  if (!body.trim()) return null;
  const trimmed = body.slice(0, 24_000);

  const attempts: { label: string; run: () => Promise<string> }[] = [];
  if (config.voice.openaiApiKey) {
    attempts.push({
      label: "openai",
      run: () =>
        chatCompletion(
          config.voice.openaiBaseUrl,
          config.voice.openaiApiKey!,
          config.voice.openaiChatModel || "gpt-4o-mini",
          trimmed,
        ),
    });
  }
  if (config.voice.openrouterApiKey) {
    attempts.push({
      label: "openrouter",
      run: () =>
        chatCompletion(
          config.voice.openrouterBaseUrl,
          config.voice.openrouterApiKey!,
          config.voice.openrouterModel || "openai/gpt-4o-mini",
          trimmed,
        ),
    });
  }

  for (const attempt of attempts) {
    try {
      const parsed = parseSummary(await attempt.run());
      if (parsed) return parsed;
      logger.warn({ provider: attempt.label }, "Summary response was not valid JSON");
    } catch (error) {
      logger.warn(
        { err: error, provider: attempt.label },
        "Summary provider failed; trying fallback",
      );
    }
  }
  return null;
}
