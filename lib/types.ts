// Shared types for the RiskRadar analysis pipeline:
// input -> rules -> score -> explanation -> advice

export type RiskLevel = "safe" | "review" | "block";

/** What the user gives us. Only `text` is required. */
export interface AnalyzeInput {
  /** The SMS, email, link or transfer request, pasted as-is. */
  text: string;
  /** Optional context for a money request. */
  context?: {
    amount?: number; // amount being asked for, in USD
    usualAmount?: number; // what this person/merchant usually pays or receives
    newPayee?: boolean; // first time paying this person/account
    crossBorder?: boolean; // money would leave the country
    newDevice?: boolean; // request came from / asks you to use a new device or app
  };
  /** Phrases the user flagged after earlier checks (saved in their browser, sent with each check, never stored). */
  myKeywords?: string[];
}

export type RuleCategory =
  | "link"
  | "urgency"
  | "payment"
  | "credentials"
  | "impersonation"
  | "offer"
  | "secrecy"
  | "subscription"
  | "payment_change"
  | "amount"
  | "payee"
  | "my_keyword"
  | "job_fee"
  | "job_channel"
  | "job_offer"
  | "job_data"
  | "job_mule"
  | "job_unsolicited";

/** One rule that fired, with the exact text that triggered it. */
export interface RuleHit {
  id: string;
  category: RuleCategory;
  /** 0-1. How much this signal alone raises risk. */
  weight: number;
  /** Short label shown in the UI, e.g. "Pressure to act fast". */
  label: string;
  /** The words or values from the input that triggered the rule. Never invented. */
  evidence: string[];
}

export interface Reason {
  ruleId: string;
  label: string;
  /** Plain-language explanation built only from the rule and its evidence. */
  explanation: string;
  /** Points this reason added to the score. */
  points: number;
}

export interface AnalyzeResult {
  score: number; // 0-100
  level: RiskLevel;
  reasons: Reason[]; // top reasons, highest first
  advice: string[]; // next steps (the level advice first, then specific ones)
  /** One-line decision, e.g. "Stop. Don't pay, click or reply." */
  verdict: { title: string; detail: string };
  /** 1 to 3 concrete steps to take now, most important first. */
  steps: string[];
  hits: RuleHit[]; // every rule that fired (for debugging / dashboard)
  explainedBy: "template" | "ai";
}
