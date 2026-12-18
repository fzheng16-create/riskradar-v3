// User feedback: was RiskRadar right? And what should it watch for next time?
// Everything here is pure logic. Saving happens in lib/store.ts, only in this browser.

import type { RiskLevel } from "./types";

/** What the user said after checking a message: it really was a scam, it was fine, or they don't know yet. */
export type CheckAnswer = "scam" | "fine" | "unsure";
export const CHECK_ANSWERS: CheckAnswer[] = ["scam", "fine", "unsure"];

/** A phrase or link the user said gave a scam away. Future message checks look for it. */
export interface MyKeyword {
  term: string;
  addedAt: string; // ISO time
}

/** A merchant or customer the user confirmed as fraud in a CSV. Future files flag it. */
export interface Watched {
  kind: "merchant" | "customer";
  key: string; // merchant key or lower-case customer email, as the CSV checker reads it
  label: string; // as shown in the file
  addedAt: string; // ISO time
}

export const MAX_KEYWORDS = 50;
export const MAX_WATCHED = 100;

/**
 * Tidy a phrase the user typed. Returns null when it can't be used:
 * too short or long, or it looks like personal data (an email address, or a long run of digits
 * such as a phone or account number), which we don't want saved.
 */
export function cleanTerm(raw: string): string | null {
  const t = raw.trim().toLowerCase().replace(/\s+/g, " ").replace(/^["'“”‘’]+|["'“”‘’]+$/g, "");
  if (t.length < 3 || t.length > 60) return null;
  if (t.includes("@")) return null;
  if ((t.match(/\d/g) ?? []).length >= 6) return null;
  return t;
}

/** Split "toll payment, ezpass-help.top" into clean, unique terms. */
export function parseTerms(input: string): { terms: string[]; rejected: string[] } {
  const terms: string[] = [];
  const rejected: string[] = [];
  for (const part of input.split(/[,，\n;；]/)) {
    if (!part.trim()) continue;
    const t = cleanTerm(part);
    if (t && !terms.includes(t)) terms.push(t);
    else if (!t) rejected.push(part.trim());
  }
  return { terms, rejected };
}

/** Add new keywords, newest first, without duplicates, capped at MAX_KEYWORDS. */
export function mergeKeywords(existing: MyKeyword[], terms: string[], now: string): MyKeyword[] {
  const have = new Set(existing.map((k) => k.term));
  const added = terms.filter((t) => !have.has(t)).map((term) => ({ term, addedAt: now }));
  return [...added, ...existing].slice(0, MAX_KEYWORDS);
}

export interface Accuracy {
  /** Message checks the user answered with "scam" or "fine". */
  answered: number;
  right: number;
  caught: number; // flagged (review or block) and it was a scam
  falseAlarms: number; // flagged but it was fine
  missed: number; // marked safe but it was a scam
  clearedRight: number; // marked safe and it was fine
  unsure: number;
  waiting: number; // no answer yet
}

export function messageAccuracy(checks: { level: RiskLevel; answer?: CheckAnswer }[]): Accuracy {
  const a: Accuracy = { answered: 0, right: 0, caught: 0, falseAlarms: 0, missed: 0, clearedRight: 0, unsure: 0, waiting: 0 };
  for (const c of checks) {
    if (!c.answer) { a.waiting++; continue; }
    if (c.answer === "unsure") { a.unsure++; continue; }
    a.answered++;
    const flagged = c.level !== "safe";
    if (flagged && c.answer === "scam") a.caught++;
    else if (flagged) a.falseAlarms++;
    else if (c.answer === "scam") a.missed++;
    else a.clearedRight++;
  }
  a.right = a.caught + a.clearedRight;
  return a;
}

/** For a CSV review list: of the flagged rows the user reviewed, how many were real. */
export function csvAccuracy(queue: { key: string }[], status: Record<string, string>) {
  let confirmed = 0;
  let fine = 0;
  for (const r of queue) {
    const s = status[r.key];
    if (s === "confirmed fraud") confirmed++;
    else if (s === "looks fine") fine++;
  }
  return { reviewed: confirmed + fine, confirmed, fine, pending: queue.length - confirmed - fine };
}

export const pct = (n: number, d: number) => (d === 0 ? "–" : `${Math.round((n / d) * 100)}%`);
