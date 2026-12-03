import { describe, expect, it } from "vitest";
import {
  backoffSeconds,
  currentBusinessTime,
  isWithinCallingWindow,
} from "../services/campaigns/dispatcher";

describe("campaign dispatcher", () => {
  describe("isWithinCallingWindow", () => {
    it("accepts times inside a normal window", () => {
      expect(isWithinCallingWindow("10:00", "09:00", "21:00")).toBe(true);
      expect(isWithinCallingWindow("09:00", "09:00", "21:00")).toBe(true);
      expect(isWithinCallingWindow("21:00", "09:00", "21:00")).toBe(true);
    });

    it("rejects times outside the window", () => {
      expect(isWithinCallingWindow("08:59", "09:00", "21:00")).toBe(false);
      expect(isWithinCallingWindow("21:01", "09:00", "21:00")).toBe(false);
      expect(isWithinCallingWindow("garbage", "09:00", "21:00")).toBe(false);
    });

    it("supports windows that cross midnight", () => {
      expect(isWithinCallingWindow("23:00", "20:00", "02:00")).toBe(true);
      expect(isWithinCallingWindow("01:00", "20:00", "02:00")).toBe(true);
      expect(isWithinCallingWindow("12:00", "20:00", "02:00")).toBe(false);
    });
  });

  describe("backoffSeconds", () => {
    it("grows quadratically and caps at 30 minutes", () => {
      expect(backoffSeconds(0)).toBe(0);
      expect(backoffSeconds(1)).toBe(60);
      expect(backoffSeconds(2)).toBe(240);
      expect(backoffSeconds(5)).toBe(1500);
      expect(backoffSeconds(10)).toBe(1800); // capped
    });
  });

  describe("currentBusinessTime", () => {
    it("formats HH:MM in Asia/Dhaka", () => {
      const value = currentBusinessTime(new Date("2024-01-15T06:30:00Z"));
      expect(value).toMatch(/^\d{2}:\d{2}$/);
      // 06:30 UTC is 12:30 in Bangladesh (UTC+6)
      expect(value).toBe("12:30");
    });
  });
});
