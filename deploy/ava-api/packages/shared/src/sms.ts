import { normalizeBdPhone } from "./phone";

export const SMS_MESSAGE_MAX_CHARS = 1000;

export type ParsedSmsCommand =
  | {
      type: "CALL";
      recipientNational: string;
      recipientE164: string;
      message: string;
    }
  | {
      type: "STOP";
      /** Number to opt out. Defaults to the sender when omitted. */
      targetNational: string | null;
      targetE164: string | null;
    }
  | {
      type: "INVALID";
      reason: string;
    };

/**
 * Parse an SMS body. Only explicit `CALL <number> <message>` commands are
 * interpreted as call instructions. `STOP [number]` opts a number out.
 * Every other SMS is INVALID and must never trigger a call.
 */
export function parseSmsCommand(rawBody: string): ParsedSmsCommand {
  if (typeof rawBody !== "string" || rawBody.trim() === "") {
    return { type: "INVALID", reason: "Empty SMS body" };
  }

  // Normalize BOM, non-breaking spaces and trim.
  const body = rawBody.replace(/^\uFEFF/, "").replace(/\u00A0/g, " ").trim();

  const stopMatch = /^STOP(?:\s+(\S+))?$/i.exec(body);
  if (stopMatch) {
    if (!stopMatch[1]) {
      return { type: "STOP", targetNational: null, targetE164: null };
    }
    const target = normalizeBdPhone(stopMatch[1]);
    if (!target.ok) {
      return { type: "INVALID", reason: `Invalid STOP number: ${target.reason}` };
    }
    return {
      type: "STOP",
      targetNational: target.national,
      targetE164: target.e164,
    };
  }

  if (!/^CALL\b/i.test(body)) {
    return {
      type: "INVALID",
      reason: "Unknown command. Expected: CALL <recipient> <message>",
    };
  }

  const callMatch = /^CALL\b[ \t]*([^\s]+)[ \t\r\n]+([\s\S]+)$/i.exec(body);
  if (!callMatch) {
    return {
      type: "INVALID",
      reason: "Malformed CALL command. Expected: CALL <recipient> <message>",
    };
  }

  const recipient = normalizeBdPhone(callMatch[1]);
  if (!recipient.ok) {
    return { type: "INVALID", reason: `Invalid recipient: ${recipient.reason}` };
  }

  const message = callMatch[2].trim();
  if (message.length === 0) {
    return { type: "INVALID", reason: "Voice message is empty" };
  }
  if (Array.from(message).length > SMS_MESSAGE_MAX_CHARS) {
    return {
      type: "INVALID",
      reason: `Voice message exceeds ${SMS_MESSAGE_MAX_CHARS} characters`,
    };
  }

  return {
    type: "CALL",
    recipientNational: recipient.national,
    recipientE164: recipient.e164,
    message,
  };
}

/** Extract only a valid recipient from an SMS for early validation. */
export function extractRecipient(rawBody: string): string | null {
  const parsed = parseSmsCommand(rawBody);
  return parsed.type === "CALL" ? parsed.recipientE164 : null;
}
