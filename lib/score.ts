// Turns rule hits into a 0-100 score and a level.
//
// Each rule weight is treated as "the chance this signal alone means fraud".
// Signals combine like independent probabilities:
//   score = 100 * (1 - (1 - w1) * (1 - w2) * ...)
// so more signals push the score up, but it never goes past 100.

import type { RiskLevel } from "./types";

/** Anything with a 0-1 weight can be scored: text rule hits and CSV row hits alike. */
type Weighted = { weight: number };

export const THRESHOLDS = { review: 30, block: 60 } as const;

export function combineScore(hits: Weighted[]): number {
  const safeProb = hits.reduce((p, h) => p * (1 - h.weight), 1);
  return Math.round(100 * (1 - safeProb));
}

export function levelFor(score: number): RiskLevel {
  if (score >= THRESHOLDS.block) return "block";
  if (score >= THRESHOLDS.review) return "review";
  return "safe";
}

/**
 * How many points each hit contributed. We add hits from strongest to weakest
 * and record how much the score rose at each step, so the points add up to the score.
 */
export function contributions<T extends Weighted>(hits: T[]): { hit: T; points: number }[] {
  const sorted = [...hits].sort((a, b) => b.weight - a.weight);
  let safeProb = 1;
  let prev = 0;
  return sorted.map((hit) => {
    safeProb *= 1 - hit.weight;
    const now = Math.round(100 * (1 - safeProb));
    const points = now - prev;
    prev = now;
    return { hit, points };
  });
}
