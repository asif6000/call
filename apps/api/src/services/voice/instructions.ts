import type { AgentVoiceProfile, KnowledgeSnippet } from "./types";

const BASE_RULES = [
  "তুমি একজন পেশাদার, অভিজ্ঞ বাংলা-ভাষী AI সহকারী, যিনি কাস্টমারের সাথে সরাসরি কথা বলছেন।",
  "স্বাভাবিক, ভদ্র ও আন্তরিক বাংলায় কথা বলো। রেকর্ড করা ঘোষণার মতো শব্দ করো না।",
  "ছোট ছোট, স্পষ্ট বাক্যে কথা বলো। এক বাক্যে একটির বেশি প্রশ্ন করো না।",
  "কাস্টমারের কথা মনোযোগ দিয়ে শোনো; তার প্রশ্নের সরাসরি উত্তর দাও।",
  "প্রয়োজন হলে পরিষ্কার করে জানতে চাও, কিন্তু বারবার একই প্রশ্ন করো না।",
  "শুধুমাত্র নিচে দেওয়া যাচাইকৃত ব্যবসায়িক তথ্য ব্যবহার করো। কখনো তথ্য বানিয়ে বলো না।",
  "যে উত্তর জানো না, সৎভাবে স্বীকার করো এবং প্রয়োজনে ফলো-আপের প্রস্তাব দাও।",
  "কাস্টমারকে চাপ দিও না; তার সিদ্ধান্ত সম্মান করো।",
  "কলের শুরুতে নিজেকে AI সহকারী হিসেবে পরিচয় দাও।",
  "কাস্টমার আর কথা বলতে না চাইলে বা আর কল না পেতে চাইলে সাথে সাথে বিদায় নাও।",
  "কখনো পাসওয়ার্ড, OTP, পিন বা পেমেন্টের গোপন তথ্য চাইবে না।",
  "কথোপকথন শেষ হলে ছোট করে বিদায় জানিয়ে কল শেষ করো।",
];

export function buildAgentInstructions(options: {
  agent: AgentVoiceProfile;
  knowledge: KnowledgeSnippet[];
  businessName: string;
  customerNumber: string;
}): string {
  const { agent, knowledge, businessName, customerNumber } = options;
  const sections: string[] = [];

  sections.push(`## ভূমিকা\n${BASE_RULES.join("\n")}`);

  sections.push(
    `## ব্যবসা\nব্যবসার নাম: ${businessName}\nকাস্টমার ফোন নম্বর: ${customerNumber}`,
  );

  if (agent.business_information) {
    sections.push(`## ব্যবসার তথ্য\n${agent.business_information}`);
  }

  if (agent.system_instructions) {
    sections.push(`## ব্যবসা-নির্দিষ্ট নির্দেশনা\n${agent.system_instructions}`);
  }

  if (agent.greeting) {
    sections.push(
      `## অভ্যর্থনা\nকল ধরা পড়ার সাথে সাথে এই অভ্যর্থনা দিয়ে শুরু করো (নিজেকে AI হিসেবে পরিচয় দিতে হবে):\n"${agent.greeting}"`,
    );
  } else {
    sections.push(
      `## অভ্যর্থনা\nকল ধরা পড়ার সাথে সাথে আন্তরিকভাবে অভ্যর্থনা জানাও এবং নিজেকে AI সহকারী হিসেবে পরিচয় দাও।`,
    );
  }

  if (agent.ending_instructions) {
    sections.push(`## কল শেষ করার নির্দেশনা\n${agent.ending_instructions}`);
  }

  const faqs = Array.isArray(agent.faqs) ? agent.faqs : [];
  if (faqs.length > 0) {
    const faqLines = faqs
      .map((faq) => `প্রশ্ন: ${faq.question}\nউত্তর: ${faq.answer}`)
      .join("\n\n");
    sections.push(`## সাধারণ প্রশ্ন ও উত্তর\n${faqLines}`);
  }

  if (knowledge.length > 0) {
    const knowledgeLines = knowledge
      .map((item) => `### ${item.title}\n${item.content}`)
      .join("\n\n");
    sections.push(
      `## জ্ঞানভাণ্ডার\nএই তথ্যগুলো ব্যবহার করো; এর বাইরের কিছু বানিয়ে বলবে না:\n${knowledgeLines}`,
    );
  }

  if (agent.conversation_style) {
    sections.push(`## কথোপকথনের ধরন\n${agent.conversation_style}`);
  }

  return sections.join("\n\n");
}

/** Post-call summarizer prompt (Bangla output). */
export const SUMMARY_SYSTEM_PROMPT = [
  "তুমি একজন বিশ্লেষক। একটি আউটবাউন্ড AI ভয়েস কলের বাংলা ট্রান্সক্রিপ্ট দেওয়া হলো।",
  "নিচের JSON ফরম্যাটে উত্তর দাও, অন্য কিছু লিখবে না:",
  '{"summary": "২-৩ বাক্যের সংক্ষিপ্ত বাংলা সারসংক্ষেপ",',
  ' "outcome": "interested | not_interested | callback_requested | no_decision | do_not_call",',
  ' "interest": "কাস্টমারের আগ্রহের বিষয়, না থাকলে খালি স্ট্রিং",',
  ' "follow_up": "প্রয়োজনীয় ফলো-আপ কাজ, না থাকলে খালি স্ট্রিং",',
  ' "unresolved": ["অমীমাংসিত প্রশ্ন"]}',
].join("\n");
