// The whole loop in one function: input -> rules -> score -> explanation -> advice.

import type { AnalyzeInput, AnalyzeResult } from "./types";
import { runRules } from "./rules";
import { combineScore, contributions, levelFor } from "./score";
import { adviceFor, explainHit, stepsFor } from "./explain";
import { VERDICT } from "./actions";

import { MAX_TEXT_LENGTH } from "./limits";

export { MAX_TEXT_LENGTH };

export function analyze(input: AnalyzeInput): AnalyzeResult {
  const text = (input.text ?? "").slice(0, MAX_TEXT_LENGTH);
  const hits = runRules({ ...input, text });
  const score = combineScore(hits);
  const level = levelFor(score);

  const reasons = contributions(hits)
    .slice(0, 3)
    .map(({ hit, points }) => ({
      ruleId: hit.id,
      label: hit.label,
      explanation: explainHit(hit),
      points,
    }));

  return {
    score,
    level,
    reasons,
    advice: adviceFor(level, hits),
    verdict: VERDICT[level],
    steps: stepsFor(level, hits),
    hits,
    explainedBy: "template",
  };
}
