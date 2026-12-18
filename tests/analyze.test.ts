import { describe, expect, it } from "vitest";
import { analyze } from "@/lib/analyze";
import { combineScore, contributions, levelFor } from "@/lib/score";
import { isSafeRewrite } from "@/lib/ai";
import { SAMPLES } from "@/data/samples";

describe("synthetic samples get the expected level", () => {
  for (const s of SAMPLES) {
    it(s.name, () => {
      const r = analyze(s.input);
      expect(r.level, `score ${r.score}, hits ${r.hits.map((h) => h.id)}`).toBe(s.expected);
    });
  }
});

describe("scoring", () => {
  it("no hits means score 0 and safe", () => {
    expect(combineScore([])).toBe(0);
    expect(levelFor(0)).toBe("safe");
  });

  it("score never goes over 100", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: `r${i}`, category: "link" as const, weight: 0.6, label: "x", evidence: ["x"],
    }));
    expect(combineScore(many)).toBeLessThanOrEqual(100);
  });

  it("reason points add up to the score", () => {
    const r = analyze(SAMPLES[0].input);
    const all = contributions(r.hits).reduce((s, c) => s + c.points, 0);
    expect(all).toBe(r.score);
  });

  it("thresholds: 29 safe, 30 review, 60 block", () => {
    expect(levelFor(29)).toBe("safe");
    expect(levelFor(30)).toBe("review");
    expect(levelFor(59)).toBe("review");
    expect(levelFor(60)).toBe("block");
  });
});

describe("explanations only use real evidence", () => {
  it("every reason quotes text that is in the input or the context", () => {
    const input = SAMPLES[0].input;
    const r = analyze(input);
    expect(r.reasons.length).toBeGreaterThan(0);
    for (const hit of r.hits) {
      for (const ev of hit.evidence) {
        // evidence strings start with the matched text (links add a note in brackets)
        const core = ev.split(" (")[0].toLowerCase();
        expect(input.text.toLowerCase()).toContain(core);
      }
    }
  });

  it("result always has advice", () => {
    for (const s of SAMPLES) expect(analyze(s.input).advice.length).toBeGreaterThan(0);
  });
});

describe("AI rewrite guardrail", () => {
  it("rejects a rewrite that adds a new number", () => {
    expect(isSafeRewrite("The amount is $500 vs usual $50.", "This $500 charge is 10x normal and 90% of scams look like this.")).toBe(false);
  });
  it("accepts a rewrite that keeps the same numbers", () => {
    expect(isSafeRewrite("The amount is $500 vs usual $50.", "You're being asked for $500, but you usually pay $50.")).toBe(true);
  });
});
