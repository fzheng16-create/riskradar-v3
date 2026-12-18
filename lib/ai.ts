// Placeholder for the AI explanation layer (step 2, not used yet).
//
// Plan: send ONLY the template reasons (never the user's raw message details
// beyond the evidence already shown) to a model such as Amazon Bedrock, ask it
// to rephrase them in friendlier words, then run `isSafeRewrite` before using
// the result. If the check fails or the call errors, keep the template text.

/** Pull every number out of a string, e.g. "$500 vs $50 (10.0x)" -> ["500","50","10.0"]. */
function numbersIn(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

/**
 * Guardrail: the AI rewrite may not introduce numbers that weren't in the
 * original explanation. This catches the most common kind of made-up detail
 * (invented amounts, dates, percentages).
 */
export function isSafeRewrite(original: string, rewritten: string): boolean {
  const allowed = new Set(numbersIn(original));
  return numbersIn(rewritten).every((n) => allowed.has(n));
}

export async function rewriteWithAI(reasons: string[]): Promise<string[] | null> {
  // Not wired up in v1. Returning null means "use the template text".
  void reasons;
  return null;
}
