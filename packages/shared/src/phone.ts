const BANGLA_DIGITS: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

export interface NormalizedPhone {
  ok: true;
  /** Local/national format, e.g. 01812345678 */
  national: string;
  /** E.164 format, e.g. +8801812345678 */
  e164: string;
  /** BD mobile operator prefix, e.g. 018 */
  operator: string;
}

export interface PhoneError {
  ok: false;
  reason: string;
}

export type PhoneResult = NormalizedPhone | PhoneError;

/** Convert Bangla and Arabic-Indic digits to ASCII digits. */
export function toAsciiDigits(input: string): string {
  return input.replace(/[০-৯٠-٩]/g, (d) => BANGLA_DIGITS[d] ?? ARABIC_INDIC_DIGITS[d] ?? d);
}

/**
 * Normalize a Bangladesh mobile number.
 * Accepted inputs: 01812345678, 8801812345678, +8801812345678,
 * with optional spaces, dashes, dots or parentheses.
 * Only BD mobile numbers (013-019) are accepted.
 */
export function normalizeBdPhone(raw: string): PhoneResult {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, reason: "Phone number is empty" };
  }

  const cleaned = toAsciiDigits(raw).trim().replace(/[\s().-]/g, "");

  if (!/^\+?\d+$/.test(cleaned)) {
    return { ok: false, reason: "Phone number contains invalid characters" };
  }

  let national: string;
  if (cleaned.startsWith("+880")) {
    national = `0${cleaned.slice(4)}`;
  } else if (cleaned.startsWith("880")) {
    national = `0${cleaned.slice(3)}`;
  } else if (cleaned.startsWith("0")) {
    national = cleaned;
  } else if (cleaned.startsWith("1") && cleaned.length === 10) {
    national = `0${cleaned}`;
  } else {
    return {
      ok: false,
      reason: "Only Bangladesh numbers (+880) are supported",
    };
  }

  if (!/^01[3-9]\d{8}$/.test(national)) {
    return {
      ok: false,
      reason: "Invalid Bangladesh mobile number (expected 01[3-9]XXXXXXXX)",
    };
  }

  return {
    ok: true,
    national,
    e164: `+880${national.slice(1)}`,
    operator: national.slice(0, 3),
  };
}

export function isBangladeshMobile(raw: string): boolean {
  return normalizeBdPhone(raw).ok;
}

/** Mask a phone number for logs: +8801812***678 */
export function maskPhone(raw: string): string {
  const normalized = normalizeBdPhone(raw);
  const value = normalized.ok ? normalized.e164 : raw;
  if (value.length < 8) return "***";
  return `${value.slice(0, 7)}***${value.slice(-3)}`;
}
