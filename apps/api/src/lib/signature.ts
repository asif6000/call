import crypto from "node:crypto";

export function computeSignature(
  secret: string,
  body: string | Buffer,
  timestamp?: string | number,
): string {
  const payload =
    timestamp !== undefined
      ? Buffer.concat([
          Buffer.from(`${timestamp}.`),
          Buffer.isBuffer(body) ? body : Buffer.from(body, "utf8"),
        ])
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(body, "utf8");
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function candidateSignatures(header: string): string[] {
  return header
    .split(",")
    .flatMap((part) => part.split(";"))
    .map((part) => part.trim())
    .map((part) => part.replace(/^(sha256|v1|hmac-sha256)=/i, "").trim())
    .filter((part) => /^[a-f0-9]{64}$/i.test(part));
}

export interface VerifySignatureOptions {
  secret: string | undefined;
  signatureHeader: string | undefined;
  timestampHeader?: string | undefined;
  rawBody: string | Buffer;
  maxAgeSeconds?: number;
  now?: number;
}

/**
 * Verify HMAC-SHA256 signatures. Supports `sha256=<hex>`, `v1=<hex>` and plain
 * hex headers. When a timestamp header is present it must be recent, and the
 * signature must cover `${timestamp}.${body}` so a captured body-only
 * signature cannot be replayed with a fresh timestamp.
 */
export function verifyHmacSignature(options: VerifySignatureOptions): boolean {
  const { secret, signatureHeader, timestampHeader, rawBody } = options;
  if (!secret || !signatureHeader) return false;

  const candidates = candidateSignatures(signatureHeader);
  if (candidates.length === 0) return false;

  let normalizedTimestamp: string | undefined;
  if (timestampHeader) {
    const raw = timestampHeader.trim();
    let milliseconds: number;
    if (/^\d{10}$/.test(raw)) {
      milliseconds = Number(raw) * 1000;
    } else if (/^\d{13}$/.test(raw)) {
      milliseconds = Number(raw);
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
      milliseconds = Date.parse(raw);
    } else {
      return false;
    }
    if (!Number.isFinite(milliseconds)) return false;
    const now = options.now ?? Date.now();
    const maxAge = (options.maxAgeSeconds ?? 300) * 1000;
    if (Math.abs(now - milliseconds) > maxAge) return false;
    normalizedTimestamp = raw;
  }

  const expected = normalizedTimestamp
    ? [computeSignature(secret, rawBody, normalizedTimestamp)]
    : [computeSignature(secret, rawBody)];

  return candidates.some((candidate) =>
    expected.some((value) => safeEqual(candidate.toLowerCase(), value)),
  );
}

/** Twilio's request signature uses the full URL and sorted form params. */
export function verifyTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string | undefined,
): boolean {
  if (!signature) return false;
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  const expected = crypto
    .createHmac("sha1", authToken)
    .update(Buffer.from(data, "utf8"))
    .digest("base64");
  return safeEqual(signature, expected);
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function signPayload(secret: string, payload: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

export function verifySignedPayload(
  secret: string,
  payload: string,
  token: string | undefined,
): boolean {
  if (!token) return false;
  return safeEqual(token, signPayload(secret, payload));
}
