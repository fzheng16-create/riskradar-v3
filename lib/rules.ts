// Rule engine. Every rule is a plain function: it looks at the input and
// either returns a RuleHit (with the exact evidence it found) or null.
// Rules are deterministic, so the same input always gets the same score.
// All keyword lists here are generic public scam patterns, not any company's
// internal rules.

import type { AnalyzeInput, RuleHit } from "./types";

type Rule = (input: AnalyzeInput) => RuleHit | null;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Find which of the given patterns appear in the text (case-insensitive).
 * English terms must start at a word boundary, so "irs" doesn't match "first"
 * and "otp" doesn't match "notpaypal". Short terms (4 letters or fewer) must also
 * end at one; longer terms may run on ("prize" matches "prizes"). Chinese terms
 * have no spaces between words, so they match anywhere.
 */
export function findTerms(text: string, terms: string[]): string[] {
  const lower = text.toLowerCase();
  return terms.filter((t) => {
    const term = t.toLowerCase();
    if (!/^[\x00-\x7f]+$/.test(term)) return lower.includes(term);
    const end = term.replace(/[^a-z0-9]/g, "").length <= 4 ? "(?![a-z0-9])" : "";
    return new RegExp(`(?<![a-z0-9])${escapeRe(term)}${end}`).test(lower);
  });
}

const URL_RE = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s]*)?)/gi;
const IP_URL_RE = /\bhttps?:\/\/\d{1,3}(?:\.\d{1,3}){3}/i;

export function extractUrls(text: string): string[] {
  return Array.from(text.matchAll(URL_RE), (m) => m[1]).filter(
    // skip things like "e.g" or a bare "U.S"
    (u) => u.includes("/") || /\.[a-z]{2,}$/i.test(u.split("/")[0]),
  );
}

function hostOf(url: string): string {
  const withScheme = /^https?:\/\//i.test(url) ? url : `http://${url}`;
  try {
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

const SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "rb.gy", "cutt.ly", "ow.ly"];
const RISKY_TLDS = [".top", ".xyz", ".zip", ".click", ".icu", ".buzz", ".live", ".rest", ".cfd", ".shop"];
const BRANDS = ["paypal", "amazon", "apple", "netflix", "usps", "fedex", "ups", "chase", "wellsfargo", "bankofamerica", "irs", "venmo", "zelle", "microsoft"];
// Common look-alike swaps: 0 for o, 1 for l/i, rn for m
const LOOKALIKES = ["paypa1", "pay-pal", "amaz0n", "arnazon", "app1e", "netf1ix", "micros0ft", "we11sfargo", "chasebank-"];

// Second-level labels used under a country ending, as in amazon.co.uk or ups.com.au.
const SECOND_LEVEL = ["co", "com", "gov", "org", "net", "ac", "edu"];

/** The name a site is registered under: "www.amazon.co.uk" -> "amazon", "secure.paypal.com" -> "paypal". */
export function siteName(host: string): string {
  const labels = host.replace(/\.$/, "").split(".");
  if (labels.length < 2) return labels[0] ?? "";
  const tld = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  if (tld.length === 2 && SECOND_LEVEL.includes(second) && labels.length >= 3) return labels[labels.length - 3];
  return second;
}

/**
 * Which brand a host mentions. A brand counts when it is a whole word in the host
 * (split on dots and dashes), or, for long brand names, anywhere inside a word.
 * So "paypal-login.com" and "securepaypal.net" mention PayPal, but "groups.google.com"
 * doesn't mention UPS and "purchase.example.com" doesn't mention Chase.
 */
export function brandIn(host: string): string | undefined {
  const words = host.split(/[.-]/);
  return BRANDS.find((b) => words.includes(b) || (b.length >= 6 && words.some((w) => w.includes(b))));
}

export const linkRule: Rule = ({ text }) => {
  const urls = extractUrls(text);
  if (urls.length === 0) return null;
  const evidence: string[] = [];
  let signals = 0;
  for (const url of urls) {
    const host = hostOf(url);
    const notes: string[] = [];
    if (IP_URL_RE.test(url)) notes.push("uses a raw IP address");
    if (host.startsWith("xn--") || host.includes(".xn--")) notes.push("disguised characters");
    if (SHORTENERS.includes(host)) notes.push("link shortener hides the real site");
    if (RISKY_TLDS.some((tld) => host.endsWith(tld))) notes.push("unusual domain ending");
    if (LOOKALIKES.some((l) => host.includes(l))) notes.push("looks like a real brand but is spelled differently");
    // Brand name inside a host that isn't the brand's own domain, e.g. paypal.secure-login.com
    const brand = brandIn(host);
    if (brand && siteName(host) !== brand) {
      notes.push(`mentions ${brand} but is not ${brand}'s own site`);
    }
    if (host.split(".").length > 4) notes.push("many sub-domains");
    if (notes.length > 0) {
      evidence.push(`${host} (${notes.join("; ")})`);
      signals += notes.length;
    }
  }
  if (evidence.length === 0) return null;
  return {
    id: "suspicious_link",
    category: "link",
    weight: Math.round(Math.min(0.6, 0.35 + 0.1 * (signals - 1)) * 100) / 100,
    label: "Suspicious link",
    evidence,
  };
};

export const urgencyRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "urgent", "immediately", "right away", "act now", "within 24 hours", "within 1 hour",
    "final notice", "last warning", "account suspended", "account will be closed",
    "account locked", "will be suspended", "today only", "expires today",
    "立即", "马上", "紧急", "24小时内", "账户冻结", "最后通知",
  ]);
  if (evidence.length === 0) return null;
  return { id: "urgency", category: "urgency", weight: 0.25, label: "Pressure to act fast", evidence };
};

export const paymentMethodRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "gift card", "itunes card", "google play card", "steam card", "bitcoin", "crypto",
    "usdt", "wire transfer", "western union", "moneygram", "zelle", "cash app",
    "礼品卡", "比特币", "虚拟币", "电汇",
  ]);
  if (evidence.length === 0) return null;
  return {
    id: "hard_to_reverse_payment",
    category: "payment",
    weight: 0.35,
    label: "Asks for a payment that is hard to get back",
    evidence,
  };
};

export const credentialsRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "verification code", "one-time code", "otp", "password", "pin", "social security",
    "ssn", "login details", "confirm your account", "verify your account",
    "verify your identity", "card number", "cvv",
    "验证码", "密码", "身份证号", "银行卡号",
  ]);
  if (evidence.length === 0) return null;
  return {
    id: "credential_request",
    category: "credentials",
    weight: 0.4,
    label: "Asks for passwords, codes or ID numbers",
    evidence,
  };
};

export const impersonationRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "irs", "social security administration", "usps", "fedex", "ups", "dhl", "amazon",
    "paypal", "apple support", "microsoft support", "your bank", "fraud department",
    "customer service", "police", "immigration", "dmv",
    "公安", "海关", "客服", "银行",
  ]);
  if (evidence.length === 0) return null;
  // A brand name alone is normal; it only matters together with a link or a request.
  const hasAsk = extractUrls(text).length > 0 || /\b(call|reply|click|pay|send)\b|点击|回复|转账/i.test(text);
  if (!hasAsk) return null;
  return {
    id: "impersonation",
    category: "impersonation",
    weight: 0.2,
    label: "Claims to be a well-known company or agency",
    evidence,
  };
};

export const offerRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "you have won", "you won", "winner", "prize", "lottery", "free gift", "claim your",
    "refund is waiting", "unclaimed", "guaranteed return", "double your money",
    "中奖", "领取", "退款", "高回报",
  ]);
  if (evidence.length === 0) return null;
  return { id: "too_good_offer", category: "offer", weight: 0.25, label: "Offer that sounds too good", evidence };
};

export const secrecyRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "don't tell", "do not tell", "keep this between us", "keep it secret",
    "don't contact", "do not call the bank", "不要告诉", "保密",
  ]);
  if (evidence.length === 0) return null;
  return { id: "secrecy", category: "secrecy", weight: 0.35, label: "Asks you to keep it secret", evidence };
};

export const subscriptionRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "subscription renewed", "auto-renew", "your subscription", "you have been charged",
    "charged to your card", "membership renewal", "cancel within", "to cancel",
    "订阅", "自动续费", "扣费",
  ]);
  if (evidence.length === 0) return null;
  // A renewal notice is only risky when it pushes you to call a number or click a link.
  const pushes = extractUrls(text).length > 0 || /\bcall\b|\+?1?[-\s(]*\d{3}[-\s)]*\d{3}[-\s]*\d{4}/i.test(text);
  if (!pushes) return null;
  return {
    id: "fake_charge_notice",
    category: "subscription",
    weight: 0.35,
    label: "Charge notice that pushes you to call or click",
    evidence,
  };
};

export const paymentChangeRule: Rule = ({ text }) => {
  const evidence = findTerms(text, [
    "new account", "new bank account", "updated bank details", "new bank details",
    "changed our bank", "change of bank", "different account", "new payment details",
    "换了账户", "新账户", "新的收款账户",
  ]);
  if (evidence.length === 0) return null;
  return {
    id: "payment_details_changed",
    category: "payment_change",
    weight: 0.4,
    label: "Asks you to pay a new or changed account",
    evidence,
  };
};

export const amountRule: Rule = ({ context }) => {
  if (!context?.amount || !context.usualAmount || context.usualAmount <= 0) return null;
  const ratio = context.amount / context.usualAmount;
  if (ratio < 3) return null;
  return {
    id: "amount_spike",
    category: "amount",
    weight: ratio >= 10 ? 0.45 : 0.3,
    label: "Amount much higher than usual",
    evidence: [`$${context.amount} vs usual $${context.usualAmount} (${ratio.toFixed(1)}x)`],
  };
};

export const payeeRule: Rule = ({ context }) => {
  if (!context) return null;
  const evidence: string[] = [];
  if (context.newPayee) evidence.push("first payment to this person or account");
  if (context.crossBorder) evidence.push("money would go to another country");
  if (context.newDevice) evidence.push("new device or app involved");
  if (evidence.length === 0) return null;
  return {
    id: "unfamiliar_payee",
    category: "payee",
    weight: Math.min(0.45, 0.15 * evidence.length),
    label: "Unfamiliar payee, device or country",
    evidence,
  };
};

/** Phrases the user marked as scam signs after earlier checks. Only ever adds risk. */
export const myKeywordRule: Rule = ({ text, myKeywords }) => {
  if (!myKeywords || myKeywords.length === 0) return null;
  const evidence = findTerms(text, myKeywords);
  if (evidence.length === 0) return null;
  return {
    id: "my_keyword",
    category: "my_keyword",
    weight: 0.35,
    label: "A phrase you flagged before",
    evidence,
  };
};

export const ALL_RULES: Rule[] = [
  linkRule,
  urgencyRule,
  paymentMethodRule,
  credentialsRule,
  impersonationRule,
  offerRule,
  secrecyRule,
  subscriptionRule,
  paymentChangeRule,
  amountRule,
  payeeRule,
  myKeywordRule,
];

export function runRules(input: AnalyzeInput): RuleHit[] {
  return ALL_RULES.map((rule) => rule(input)).filter((h): h is RuleHit => h !== null);
}
