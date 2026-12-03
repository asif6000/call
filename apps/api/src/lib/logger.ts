import pino from "pino";
import { config } from "../config";

export const logger = pino({
  level: config.logLevel,
  base: { service: "voicebridge-api" },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers['x-sms-signature']",
      "req.headers['x-telephony-signature']",
      "*.apiKey",
      "*.api_key",
      "*.password",
      "*.serviceRoleKey",
      "*.token",
    ],
    censor: "[redacted]",
  },
});
