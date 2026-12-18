// v3.4: follow-up feedback, accuracy, and learning from what the user marked.
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { analyze } from "@/lib/analyze";
import { SAMPLES } from "@/data/samples";
import { analyzeCsv } from "@/lib/csv/analyze";
import { cleanTerm, csvAccuracy, mergeKeywords, messageAccuracy, parseTerms, pct, MAX_KEYWORDS, type Watched } from "@/lib/feedback";
import { feedbackLogCsv } from "@/lib/report/feedbackLog";
import { isKeyword, isSavedCheck, isWatched, toSavedCsv } from "@/lib/store";
import { POST } from "@/app/api/analyze/route";
import { resetRateLimit } from "@/lib/rateLimit";

const sample = (name: string) => readFileSync(`public/samples/${name}`, "utf8");
const byName = (n: string) => SAMPLES.find((s) => s.name === n)!.input;

describe("keywords the user types", () => {
  it("cleans phrases and rejects personal data", () => {
    expect(cleanTerm('  "Toll   Payment" ')).toBe("toll payment");
    expect(cleanTerm("ab")).toBeNull();
    expect(cleanTerm("me@example.com")).toBeNull();
    expect(cleanTerm("call 555 123 4567")).toBeNull();
    expect(cleanTerm("x".repeat(61))).toBeNull();
    expect(cleanTerm("ezpass-help.top")).toBe("ezpass-help.top");
  });

  it("splits on commas, Chinese commas, semicolons and new lines", () => {
    const { terms, rejected } = parseTerms("toll payment，ezpass-help.top; Toll Payment\nhi\n5551234567");
    expect(terms).toEqual(["toll payment", "ezpass-help.top"]);
    expect(rejected).toEqual(["hi", "5551234567"]);
  });

  it("merges newest first without duplicates, capped", () => {
    const one = mergeKeywords([], ["a b c"], "t1");
    const two = mergeKeywords(one, ["a b c", "d e f"], "t2");
    expect(two.map((k) => k.term)).toEqual(["d e f", "a b c"]);
    const many = mergeKeywords([], Array.from({ length: 80 }, (_, i) => `term ${i}`), "t");
    expect(many).toHaveLength(MAX_KEYWORDS);
  });
});

describe("message checks use the user's keywords", () => {
  it("a harmless message with one flagged phrase becomes a check-first result", () => {
    const base = analyze(byName("Friend dinner split"));
    expect(base.level).toBe("safe");
    const text = byName("Friend dinner split").text + " Also see my-split-app.top";
    const r = analyze({ ...byName("Friend dinner split"), text, myKeywords: ["my-split-app.top"] });
    const hit = r.reasons.find((x) => x.ruleId === "my_keyword");
    expect(hit).toBeDefined();
    expect(hit!.explanation).toMatch(/you marked as a scam sign/);
    expect(r.score).toBeGreaterThanOrEqual(35);
  });

  it("keywords never lower a score", () => {
    for (const s of SAMPLES) {
      const before = analyze(s.input).score;
      const after = analyze({ ...s.input, myKeywords: ["zzz never appears", "dinner"] }).score;
      expect(after).toBeGreaterThanOrEqual(before);
    }
  });

  it("the API cleans keywords before using them", async () => {
    resetRateLimit();
    const res = await POST(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "Pay the toll at ezpass-help.top", myKeywords: ["EZPASS-HELP.TOP", 42, "me@x.com", "ab"] }),
      }),
    );
    const r = await res.json();
    const hit = r.reasons.find((x: { ruleId: string }) => x.ruleId === "my_keyword");
    expect(hit).toBeDefined();
  });
});

describe("CSV files flag what the user confirmed as fraud", () => {
  it("a remembered merchant gets a watchlist reason and a dispute action", () => {
    const text = sample("card-transactions.csv");
    const before = analyzeCsv(text);
    const row = before.results.find((r) => r.level === "safe" && r.subject)!;
    expect(row).toBeDefined();
    const w: Watched = { ...row.subject!, addedAt: "2026-12-18T10:00:00.000Z" };
    const after = analyzeCsv(text, undefined, [w]);
    const same = after.results.filter((r) => r.subject?.key === w.key);
    expect(same.length).toBeGreaterThan(0);
    for (const r of same) {
      expect(r.reasons.some((x) => x.id === "watchlist")).toBe(true);
      expect(r.level).not.toBe("safe");
    }
    expect(same[0].reasons.find((x) => x.id === "watchlist")!.explanation).toMatch(/2026-12-18/);
  });

  it("a remembered customer gets flagged on store orders", () => {
    const text = sample("store-orders.csv");
    const before = analyzeCsv(text);
    const row = before.results.find((r) => r.subject)!;
    const after = analyzeCsv(text, undefined, [{ ...row.subject!, addedAt: "2026-12-18T10:00:00.000Z" }]);
    const r = after.results.find((x) => x.key === row.key)!;
    expect(r.reasons.some((x) => x.id === "watchlist")).toBe(true);
    expect(r.score).toBeGreaterThan(row.score);
  });

  it("without a watchlist nothing changes", () => {
    const text = sample("card-transactions.csv");
    expect(analyzeCsv(text, undefined, []).summary).toEqual(analyzeCsv(text).summary);
  });
});

describe("accuracy", () => {
  it("counts caught, false alarms, missed and waiting", () => {
    const a = messageAccuracy([
      { level: "block", answer: "scam" },
      { level: "review", answer: "fine" },
      { level: "safe", answer: "scam" },
      { level: "safe", answer: "fine" },
      { level: "block", answer: "unsure" },
      { level: "review" },
    ]);
    expect(a).toEqual({ answered: 4, right: 2, caught: 1, falseAlarms: 1, missed: 1, clearedRight: 1, unsure: 1, waiting: 1 });
    expect(pct(a.right, a.answered)).toBe("50%");
    expect(pct(0, 0)).toBe("–");
  });

  it("counts reviewed CSV flags", () => {
    const c = csvAccuracy([{ key: "1" }, { key: "2" }, { key: "3" }], { "1": "confirmed fraud", "2": "looks fine" });
    expect(c).toEqual({ reviewed: 2, confirmed: 1, fine: 1, pending: 1 });
  });
});

describe("feedback log and saved data", () => {
  it("writes one line per check and per flagged row, with whether RiskRadar was right", () => {
    const a = analyzeCsv(sample("store-orders.csv"));
    const saved = toSavedCsv("store-orders.csv", a, {});
    saved.status[saved.queue[0].key] = "confirmed fraud";
    const log = feedbackLogCsv(
      [
        { at: "2026-12-18T10:00:00.000Z", score: 80, level: "block", topReason: "Suspicious link", answer: "scam", answeredAt: "2026-12-18T11:00:00.000Z" },
        { at: "2026-12-18T09:00:00.000Z", score: 10, level: "safe", topReason: "", answer: "scam" },
        { at: "2026-12-18T08:00:00.000Z", score: 40, level: "review", topReason: "Urgent wording" },
      ],
      saved,
    ).split("\n");
    expect(log[0]).toBe("source,item,checked_at,riskradar_said,score,top_reason,you_found,answered_at,right");
    expect(log).toHaveLength(1 + 3 + saved.queue.length);
    expect(log[1]).toMatch(/was a scam,.*,yes$/);
    expect(log[2]).toMatch(/no \(missed\)$/);
    expect(log[3]).toMatch(/no answer yet,,$/);
    expect(log[4]).toMatch(/confirmed fraud,,yes$/);
  });

  it("validates what it reads back from storage", () => {
    expect(isSavedCheck({ at: "x", score: 1, level: "safe", topReason: "", answer: "scam" })).toBe(true);
    expect(isSavedCheck({ at: "x", score: 1, level: "safe", topReason: "", answer: "maybe" })).toBe(false);
    expect(isKeyword({ term: "a b c", addedAt: "t" })).toBe(true);
    expect(isKeyword({ term: 3 })).toBe(false);
    expect(isWatched({ kind: "merchant", key: "k", label: "K", addedAt: "t" })).toBe(true);
    expect(isWatched({ kind: "bank", key: "k", label: "K", addedAt: "t" })).toBe(false);
  });
});
