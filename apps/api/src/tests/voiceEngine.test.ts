import { describe, expect, it } from "vitest";
import { buildAgentInstructions } from "../services/voice/instructions";
import { parseSummary } from "../services/voice/summarizer";
import type { AgentVoiceProfile } from "../services/voice/types";

const agent: AgentVoiceProfile = {
  id: "00000000-0000-0000-0000-000000000001",
  name: "Test Agent",
  business_name: "Acme Ltd",
  business_information: "আমরা পোশাক বিক্রি করি।",
  system_instructions: "সদয় বাংলায় কথা বলুন।",
  greeting: "আসসালামু আলাইকুম! আমি একটি AI সহকারী।",
  voice: "shimmer",
  voice_speed: 1,
  conversation_style: "professional",
  max_call_duration: 180,
  ending_instructions: null,
  faqs: [{ question: "দাম কত?", answer: "৫০০ টাকা থেকে শুরু।" }],
  ai_model: null,
  voice_provider: null,
  active: true,
};

describe("buildAgentInstructions", () => {
  it("includes the mandatory AI-identity and safety rules", () => {
    const text = buildAgentInstructions({
      agent,
      knowledge: [],
      businessName: "Acme Ltd",
      customerNumber: "+8801700000000",
    });
    expect(text).toContain("AI সহকারী");
    expect(text).toContain("পাসওয়ার্ড, OTP");
    expect(text).toContain("ব্যবসার নাম: Acme Ltd");
    expect(text).toContain("আমরা পোশাক বিক্রি করি।");
    expect(text).toContain("সদয় বাংলায় কথা বলুন।");
  });

  it("includes FAQs and knowledge snippets", () => {
    const text = buildAgentInstructions({
      agent,
      knowledge: [{ title: "ডেলিভারি", content: "ঢাকায় ২ দিনে ডেলিভারি।" }],
      businessName: "Acme Ltd",
      customerNumber: "+8801700000000",
    });
    expect(text).toContain("দাম কত?");
    expect(text).toContain("ঢাকায় ২ দিনে ডেলিভারি।");
  });
});

describe("parseSummary", () => {
  it("parses a valid Bangla summary JSON", () => {
    const parsed = parseSummary(
      'Prefix {"summary":"কাস্টমার আগ্রহী।","outcome":"interested","interest":"দাম","follow_up":"কল দেওয়া","unresolved":["ডেলিভারি সময়"]} suffix',
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.outcome).toBe("interested");
    expect(parsed!.unresolved).toHaveLength(1);
  });

  it("rejects unknown outcomes and non-JSON", () => {
    expect(parseSummary("no json here")).toBeNull();
    expect(parseSummary('{"summary":"x","outcome":"maybe"}')).toBeNull();
  });
});
