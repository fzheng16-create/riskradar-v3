// Turns rule hits into plain-language reasons and next steps.
//
// v1 uses templates only, so every sentence comes straight from a rule and
// the evidence it found. Later, lib/ai.ts can rewrite these sentences to sound
// friendlier, but it is only allowed to rephrase, never to add facts.

import type { RiskLevel, RuleCategory, RuleHit } from "./types";

function quote(evidence: string[]): string {
  return evidence.map((e) => `"${e}"`).join(", ");
}

const EXPLAIN: Record<RuleCategory, (h: RuleHit) => string> = {
  link: (h) => `The link doesn't look like a real company's website: ${h.evidence.join("; ")}.`,
  urgency: (h) => `It pushes you to act fast (${quote(h.evidence)}). Scammers rush people so they don't stop to check.`,
  payment: (h) => `It asks for ${quote(h.evidence)}. Money sent this way is very hard to get back.`,
  credentials: (h) => `It asks for ${quote(h.evidence)}. Real companies don't ask for these by text or email.`,
  impersonation: (h) => `It claims to be from ${quote(h.evidence)} and asks you to do something. Check with them directly, not through this message.`,
  offer: (h) => `It promises something unexpected (${quote(h.evidence)}). Surprise prizes and refunds are a common hook.`,
  secrecy: (h) => `It asks you to keep quiet (${quote(h.evidence)}). Being told not to talk to anyone is a strong warning sign.`,
  subscription: (h) => `It's a charge notice (${quote(h.evidence)}) that pushes you to call or click. Fake renewal notices try to get you on the phone.`,
  payment_change: (h) => `It asks you to send money to a different account (${quote(h.evidence)}). Changed bank details are the most common invoice scam.`,
  amount: (h) => `The amount is far above normal: ${h.evidence[0]}.`,
  payee: (h) => `Some details are new to you: ${h.evidence.join(", ")}.`,
  my_keyword: (h) => `It contains ${quote(h.evidence)}, which you marked as a scam sign after an earlier check.`,
};

const ADVICE: Record<RuleCategory, string> = {
  link: "Don't tap the link. Type the company's address yourself or use its official app.",
  urgency: "Slow down. A real problem will still be there in an hour.",
  payment: "Don't pay with gift cards, crypto or wire transfers to someone you haven't met.",
  credentials: "Never share passwords, one-time codes or ID numbers. If you already did, change your password now.",
  impersonation: "Contact the company using the phone number on its website or the back of your card.",
  offer: "Ignore prizes or refunds you didn't expect. You don't need to reply.",
  secrecy: "Talk to someone you trust before doing anything.",
  subscription: "Check your real account or bank app for the charge instead of calling the number in the message.",
  payment_change: "Call the person on a number you already have to confirm the new account before paying.",
  amount: "Confirm the amount with the person through a channel you already use.",
  payee: "Verify the payee by phone or in person before the first payment.",
  my_keyword: "You've seen this before. Handle it the way you did last time: don't reply, pay or tap anything.",
};

const LEVEL_ADVICE: Record<RiskLevel, string> = {
  safe: "No common scam signs found. Still, only act if you were expecting this message.",
  review: "Check this with the sender through a channel you already trust before you act.",
  block: "Treat this as a likely scam. Don't reply, don't pay, and report or delete it.",
};

export function explainHit(hit: RuleHit): string {
  return EXPLAIN[hit.category](hit);
}

function specificAdvice(hits: RuleHit[]): string[] {
  const seen = new Set<RuleCategory>();
  const specific: string[] = [];
  for (const h of [...hits].sort((a, b) => b.weight - a.weight)) {
    if (seen.has(h.category)) continue;
    seen.add(h.category);
    specific.push(ADVICE[h.category]);
  }
  return specific;
}

export function adviceFor(level: RiskLevel, hits: RuleHit[]): string[] {
  return [LEVEL_ADVICE[level], ...specificAdvice(hits).slice(0, 3)];
}

/** The 1 to 3 things to do right now. The verdict line above them already says stop / pause / okay. */
export function stepsFor(level: RiskLevel, hits: RuleHit[]): string[] {
  const specific = specificAdvice(hits);
  if (level === "block") return [...specific.slice(0, 2), "Report it as junk or spam, then delete it."];
  if (level === "review") return specific.length > 0 ? specific.slice(0, 3) : [LEVEL_ADVICE.review];
  return ["Only act on it if you were expecting it. If you weren't, you can ignore it."];
}
