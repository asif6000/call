import { describe, expect, it } from "vitest";
import {
  AI_DISCLOSURE_BN,
  TERMINAL_CALL_STATUSES,
  buildCallScript,
  estimateCostCents,
  normalizeBdPhone,
  parseSmsCommand,
  toAsciiDigits,
} from "@voicebridge/shared";

describe("normalizeBdPhone", () => {
  it("accepts local, 880 and +880 formats", () => {
    for (const input of [
      "01812345678",
      "8801812345678",
      "+8801812345678",
      "+880 1812-345678",
    ]) {
      expect(normalizeBdPhone(input)).toEqual({
        ok: true,
        national: "01812345678",
        e164: "+8801812345678",
        operator: "018",
      });
    }
  });

  it("accepts ten-digit numbers without the leading zero", () => {
    expect(normalizeBdPhone("1812345678")).toMatchObject({
      ok: true,
      e164: "+8801812345678",
    });
  });

  it("normalizes Bangla and Arabic-Indic digits", () => {
    expect(toAsciiDigits("০১৮১২৩৪৫৬৭৮")).toBe("01812345678");
    expect(toAsciiDigits("٠١٨١٢٣٤٥٦٧٨")).toBe("01812345678");
    expect(normalizeBdPhone("০১৮১২৩৪৫৬৭৮")).toMatchObject({
      ok: true,
      e164: "+8801812345678",
    });
  });

  it("rejects non-mobile and non-BD numbers", () => {
    expect(normalizeBdPhone("01212345678").ok).toBe(false);
    expect(normalizeBdPhone("+14155552671").ok).toBe(false);
    expect(normalizeBdPhone("hello").ok).toBe(false);
    expect(normalizeBdPhone("").ok).toBe(false);
  });
});

describe("parseSmsCommand", () => {
  it("parses a CALL command with Bangla message", () => {
    const parsed = parseSmsCommand("CALL 01912345678 আপনার অর্ডার নিশ্চিত হয়েছে");
    expect(parsed).toEqual({
      type: "CALL",
      recipientNational: "01912345678",
      recipientE164: "+8801912345678",
      message: "আপনার অর্ডার নিশ্চিত হয়েছে",
    });
  });

  it("is case-insensitive and supports multi-line messages", () => {
    const parsed = parseSmsCommand("call 01912345678 hello\nsecond line");
    expect(parsed).toMatchObject({
      type: "CALL",
      message: "hello\nsecond line",
    });
  });

  it("parses STOP with and without an explicit target", () => {
    expect(parseSmsCommand("STOP")).toEqual({
      type: "STOP",
      targetNational: null,
      targetE164: null,
    });
    expect(parseSmsCommand("stop 01912345678")).toEqual({
      type: "STOP",
      targetNational: "01912345678",
      targetE164: "+8801912345678",
    });
  });

  it("never treats arbitrary text as a call command", () => {
    for (const body of [
      "hello",
      "CALLME 01912345678 hi",
      "CALL",
      "CALL 01912345678",
      "CALL 01212345678 hi",
      "please CALL 01912345678 hi",
    ]) {
      expect(parseSmsCommand(body).type).toBe("INVALID");
    }
  });

  it("rejects oversized messages", () => {
    const parsed = parseSmsCommand(`CALL 01912345678 ${"ক".repeat(1001)}`);
    expect(parsed.type).toBe("INVALID");
  });
});

describe("call script and estimates", () => {
  it("always prepends the Bangla AI disclosure", () => {
    const script = buildCallScript("আপনার অর্ডার প্রস্তুত", "bn");
    expect(script.startsWith(AI_DISCLOSURE_BN)).toBe(true);
    expect(script).toContain("আপনার অর্ডার প্রস্তুত");
  });

  it("uses an English disclosure for English calls", () => {
    expect(buildCallScript("Your order is ready", "en")).toContain(
      "This is an automated AI voice call.",
    );
  });

  it("charges nothing when no rate is configured", () => {
    expect(estimateCostCents(120, 0)).toBe(0);
    expect(estimateCostCents(120, -1)).toBe(0);
  });

  it("rounds estimates up to whole cents", () => {
    expect(estimateCostCents(60, 1)).toBe(100);
    expect(estimateCostCents(30, 1)).toBe(50);
    expect(estimateCostCents(1, 2)).toBe(4);
  });

  it("keeps terminal statuses accurate", () => {
    expect(TERMINAL_CALL_STATUSES.has("completed")).toBe(true);
    expect(TERMINAL_CALL_STATUSES.has("failed")).toBe(true);
    expect(TERMINAL_CALL_STATUSES.has("queued")).toBe(false);
    expect(TERMINAL_CALL_STATUSES.has("ringing")).toBe(false);
  });
});
