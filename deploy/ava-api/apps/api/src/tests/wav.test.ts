import { describe, expect, it } from "vitest";
import { buildMockSpeech, buildWav, parseWav } from "../services/tts/wav";

describe("parseWav", () => {
  it("parses generated 16-bit PCM WAV audio", () => {
    const samples = new Int16Array(8000);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 8000);
    }
    const buffer = buildWav(samples, 8000);
    const parsed = parseWav(buffer);
    expect(parsed.sampleRate).toBe(8000);
    expect(parsed.channels).toBe(1);
    expect(parsed.bitsPerSample).toBe(16);
    expect(parsed.dataSize).toBe(16000);
    expect(parsed.durationSeconds).toBe(1);
  });

  it("builds an audible development placeholder", () => {
    const parsed = parseWav(buildMockSpeech(2, 8000));
    expect(parsed.durationSeconds).toBe(2);
    expect(parsed.dataSize).toBeGreaterThan(0);
  });

  it("rejects non-WAV and truncated files", () => {
    expect(() => parseWav(Buffer.from("this is not audio"))).toThrow(/RIFF|too small/);
    expect(() => parseWav(Buffer.alloc(20))).toThrow(/too small/);
  });

  it("rejects compressed WAV audio", () => {
    const buffer = buildWav(new Int16Array(800), 8000);
    buffer.writeUInt16LE(3, 20);
    expect(() => parseWav(buffer)).toThrow(/PCM/);
  });

  it("rejects WAV files missing data chunks", () => {
    const buffer = buildWav(new Int16Array(800), 8000);
    buffer.write("XXXX", 36, "ascii");
    expect(() => parseWav(buffer)).toThrow(/missing WAV chunks/);
  });
});
