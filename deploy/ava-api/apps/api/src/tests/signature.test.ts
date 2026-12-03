import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  computeSignature,
  randomToken,
  signPayload,
  verifyHmacSignature,
  verifySignedPayload,
  verifyTwilioSignature,
} from "../lib/signature";

const secret = "test-webhook-secret";
const body = JSON.stringify({ id: "msg-1", text: "CALL 01912345678 hi" });

describe("verifyHmacSignature", () => {
  it("accepts a valid timestamped signature", () => {
    const now = 1_730_000_000_000;
    const timestamp = String(Math.floor(now / 1000));
    const signature = computeSignature(secret, body, timestamp);
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: signature,
        timestampHeader: timestamp,
        rawBody: body,
        now,
      }),
    ).toBe(true);
  });

  it("accepts prefixed signature headers", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = computeSignature(secret, body, timestamp);
    for (const header of [`sha256=${signature}`, `v1=${signature}`, signature.toUpperCase()]) {
      expect(
        verifyHmacSignature({
          secret,
          signatureHeader: header,
          timestampHeader: timestamp,
          rawBody: body,
        }),
      ).toBe(true);
    }
  });

  it("accepts body-only signatures for gateway compatibility", () => {
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: computeSignature(secret, body),
        rawBody: body,
      }),
    ).toBe(true);
  });

  it("rejects wrong secrets, malformed headers and missing data", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = computeSignature(secret, body, timestamp);
    expect(
      verifyHmacSignature({
        secret: "wrong-secret",
        signatureHeader: signature,
        timestampHeader: timestamp,
        rawBody: body,
      }),
    ).toBe(false);
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: "not-a-signature",
        timestampHeader: timestamp,
        rawBody: body,
      }),
    ).toBe(false);
    expect(
      verifyHmacSignature({ secret, signatureHeader: undefined, rawBody: body }),
    ).toBe(false);
    expect(
      verifyHmacSignature({ secret: undefined, signatureHeader: signature, rawBody: body }),
    ).toBe(false);
  });

  it("rejects stale timestamps and invalid timestamp headers", () => {
    const now = 1_730_000_000_000;
    const staleTimestamp = String(Math.floor(now / 1000) - 301);
    const staleSignature = computeSignature(secret, body, staleTimestamp);
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: staleSignature,
        timestampHeader: staleTimestamp,
        rawBody: body,
        now,
      }),
    ).toBe(false);
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: computeSignature(secret, body),
        timestampHeader: "yesterday",
        rawBody: body,
        now,
      }),
    ).toBe(false);
  });

  it("rejects a body-only signature when a timestamp is present", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: computeSignature(secret, body),
        timestampHeader: timestamp,
        rawBody: body,
      }),
    ).toBe(false);
  });

  it("rejects body tampering", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = computeSignature(secret, body, timestamp);
    expect(
      verifyHmacSignature({
        secret,
        signatureHeader: signature,
        timestampHeader: timestamp,
        rawBody: `${body} `,
      }),
    ).toBe(false);
  });
});

describe("signed payloads", () => {
  it("round-trips a call audio token", () => {
    const token = signPayload(secret, "call:123");
    expect(verifySignedPayload(secret, "call:123", token)).toBe(true);
    expect(verifySignedPayload(secret, "call:124", token)).toBe(false);
    expect(verifySignedPayload(secret, "call:123", undefined)).toBe(false);
  });

  it("generates unpredictable tokens", () => {
    expect(randomToken(16)).not.toBe(randomToken(16));
    expect(randomToken(16).length).toBeGreaterThanOrEqual(20);
  });
});

describe("verifyTwilioSignature", () => {
  it("accepts a correctly signed request", () => {
    const url = "https://api.example.com/api/webhooks/telephony/twilio";
    const params = { CallSid: "CA123", CallStatus: "completed" };
    const data = Object.keys(params)
      .sort()
      .reduce((acc, key) => acc + key + params[key], url);
    const signature = crypto.createHmac("sha1", "auth-token").update(data).digest("base64");
    expect(verifyTwilioSignature("auth-token", url, params, signature)).toBe(true);
    expect(verifyTwilioSignature("wrong-token", url, params, signature)).toBe(false);
    expect(verifyTwilioSignature("auth-token", url, params, undefined)).toBe(false);
  });
});
