import { describe, expect, it } from "vitest";
import {
  VOICE_CATALOG,
  getDefaultVoiceId,
  getVoiceDefinition,
  toVoiceOptions,
} from "../services/tts/voices";

describe("voice catalog", () => {
  it("exposes stable Bangla and English voice IDs", () => {
    expect(getDefaultVoiceId("bn")).toBe("bn-BD-female");
    expect(getDefaultVoiceId("en")).toBe("en-US-female");
    expect(VOICE_CATALOG.map((voice) => voice.id)).toEqual([
      "bn-BD-female",
      "bn-BD-male",
      "en-US-female",
      "en-US-male",
    ]);
  });

  it("maps public voice IDs to Azure neural voices", () => {
    expect(getVoiceDefinition("bn-BD-female").azureVoice).toBe(
      "bn-BD-NabanitaNeural",
    );
    expect(getVoiceDefinition("bn-BD-male").azureVoice).toBe("bn-BD-PradeepNeural");
    expect(getVoiceDefinition("en-US-female").azureVoice).toBe("en-US-JennyNeural");
  });

  it("rejects unknown voices", () => {
    expect(() => getVoiceDefinition("xx-XX-unknown")).toThrow(/Unknown voice/);
  });

  it("serializes options with availability", () => {
    const options = toVoiceOptions("mock", false);
    expect(options).toHaveLength(4);
    expect(options.every((option) => option.available === false)).toBe(true);
    expect(options.every((option) => option.provider === "mock")).toBe(true);
  });
});
