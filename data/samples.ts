// Synthetic examples, written by hand for demos and tests.
// None of these come from a real company, customer, merchant list or internal rule.
// Domains use made-up names or the reserved example.* domains.

import type { AnalyzeInput } from "@/lib/types";

export interface Sample {
  name: string;
  input: AnalyzeInput;
  expected: "safe" | "review" | "block";
}

export const SAMPLES: Sample[] = [
  {
    name: "Fake delivery text",
    input: {
      text: "USPS: Your package is on hold due to an unpaid fee. Pay within 24 hours or it will be returned: http://usps-redelivery.top/pay",
    },
    expected: "block",
  },
  {
    name: "Gift card boss scam",
    input: {
      text: "Hi, it's your manager. I'm in a meeting, need you to buy 5 Google Play cards right away for a client. Keep this between us, I'll pay you back.",
    },
    expected: "block",
  },
  {
    name: "Fake subscription renewal",
    input: {
      text: "Your subscription renewed: $399.99 charged to your card. If you did not authorize this, call 1-888-555-0142 to cancel within 24 hours.",
    },
    // No link to check, so it lands in "review": check your real account first.
    expected: "review",
  },
  {
    name: "Unusual invoice payment",
    input: {
      text: "Hi, please send the deposit for the logo project to our new account. Thanks!",
      context: { amount: 2500, usualAmount: 300, newPayee: true, crossBorder: true },
    },
    expected: "block",
  },
  {
    name: "Account verification link",
    input: {
      text: "Your account is locked. Verify your account here: https://paypal.account-check.example.net/login",
    },
    expected: "block",
  },
  {
    name: "Friend dinner split",
    input: { text: "Hey! Dinner was $84 total, can you Venmo me $42 when you get a chance?" },
    expected: "safe",
  },
  {
    name: "Normal shipping update",
    input: { text: "Your order has shipped and should arrive Thursday. Thanks for shopping with us!" },
    expected: "safe",
  },
  {
    name: "Fake remote job (tasks)",
    input: {
      text: "Hi! I'm a recruiter from Example Staffing Group. We have a remote part-time job: just like videos and rate products, earn $200 to $500 per day, no experience needed. Add me on Telegram @hr_lisa_jobs to start. A $50 registration fee unlocks your first tasks.",
    },
    expected: "block",
  },
  {
    name: "Fake job check scam",
    input: {
      text: "Congratulations, you've been hired as a remote Data Entry Assistant after your chat interview. We will mail you a check for $2,800. Deposit the check, keep $300 for your first week, and send the rest to our equipment vendor through Zelle.",
    },
    expected: "block",
  },
  {
    name: "Real interview invite",
    input: {
      text: "Hi Jordan, thanks for applying to the Data Analyst position at Maple & Pine Analytics. We'd like to set up a 30-minute video interview next week. Please reply with two times that work for you.",
    },
    expected: "safe",
  },
];
