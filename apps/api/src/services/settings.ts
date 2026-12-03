import { config } from "../config";
import { db } from "../lib/supabase";
import { ValidationError } from "../lib/errors";

export const SETTING_DEFINITIONS: Record<
  string,
  { default: string; description: string; validation?: (value: string) => boolean }
> = {
  "voice.default_bn": {
    default: "bn-BD-female",
    description: "Default Bangla voice",
  },
  "voice.default_en": {
    default: "en-US-female",
    description: "Default English voice",
  },
  "voice.default_speed": {
    default: "1",
    description: "Default speaking speed (0.5 - 2.0)",
    validation: (value) => {
      const number = Number(value);
      return Number.isFinite(number) && number >= 0.5 && number <= 2;
    },
  },
  "voice.chars_per_second": {
    default: String(config.tts.charsPerSecond),
    description: "Characters per second used for duration estimates",
    validation: (value) => {
      const number = Number(value);
      return Number.isFinite(number) && number >= 4 && number <= 40;
    },
  },
  "calls.max_message_chars": {
    default: String(config.tts.maxChars),
    description: "Maximum message length in characters",
    validation: (value) => {
      const number = Number(value);
      return Number.isInteger(number) && number >= 20 && number <= 2000;
    },
  },
  "system.organization_name": {
    default: "VoiceBridge",
    description: "Organization display name",
  },
  "system.support_email": {
    default: "",
    description: "Support contact email",
    validation: (value) => value === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value),
  },
};

export async function getSettingsMap(): Promise<Record<string, string>> {
  const { data, error } = await db()
    .from("system_settings")
    .select("setting_key,setting_value");
  if (error) throw error;

  const result: Record<string, string> = {};
  for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
    result[key] = definition.default;
  }
  for (const row of data ?? []) {
    if (row.setting_key in SETTING_DEFINITIONS) {
      result[row.setting_key] = row.setting_value ?? SETTING_DEFINITIONS[row.setting_key].default;
    }
  }
  return result;
}

export async function getSetting(key: string): Promise<string> {
  const settings = await getSettingsMap();
  return settings[key] ?? "";
}

export async function updateSettings(
  updates: Record<string, string>,
  adminId: string,
): Promise<Record<string, string>> {
  const entries = Object.entries(updates ?? {});
  if (entries.length === 0) {
    throw new ValidationError("No settings provided");
  }
  if (entries.length > 50) {
    throw new ValidationError("Too many settings in one request");
  }

  for (const [key, value] of entries) {
    const definition = SETTING_DEFINITIONS[key];
    if (!definition) {
      throw new ValidationError(`Unknown setting: ${key}`);
    }
    if (typeof value !== "string") {
      throw new ValidationError(`Setting ${key} must be a string`);
    }
    if (definition.validation && !definition.validation(value)) {
      throw new ValidationError(`Invalid value for ${key}`);
    }
  }

  const rows = entries.map(([key, value]) => ({
    setting_key: key,
    setting_value: value,
    updated_by: adminId,
    updated_at: new Date().toISOString(),
  }));

  const { error } = await db()
    .from("system_settings")
    .upsert(rows, { onConflict: "setting_key" });
  if (error) throw error;

  return getSettingsMap();
}

export async function getVoiceDefaults(): Promise<{
  bn: string;
  en: string;
  speed: number;
  maxChars: number;
  charsPerSecond: number;
}> {
  const settings = await getSettingsMap();
  const configuredMax = Number(settings["calls.max_message_chars"]);
  return {
    bn: settings["voice.default_bn"],
    en: settings["voice.default_en"],
    speed: Number(settings["voice.default_speed"]),
    maxChars:
      Number.isFinite(configuredMax) && configuredMax > 0
        ? Math.min(configuredMax, config.tts.maxChars)
        : config.tts.maxChars,
    charsPerSecond: Number(settings["voice.chars_per_second"]),
  };
}
