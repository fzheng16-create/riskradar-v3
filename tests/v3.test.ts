import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { jsPDF } from "jspdf";
import { analyzeCsv, isRiskRadarExport, queueToCsv } from "@/lib/csv/analyze";
import { computeDashboard } from "@/lib/dashboard";
import { buildReportPdf } from "@/lib/report/pdf";
import { toSavedCsv } from "@/lib/store";

const sample = (f: string) => readFileSync(path.join(__dirname, "..", "public", "samples", f), "utf8");

describe("v3 fixes", () => {
  const card = analyzeCsv(sample("card-transactions.csv"));

  it("says 'twice on' for a same-day double charge", () => {
    const dup = card.results.flatMap((r) => r.reasons).find((x) => x.id === "duplicate_charge");
    expect(dup?.explanation).toContain("twice on 2026-11-14");
    expect(dup?.explanation).not.toContain("and again on");
  });

  it("recognizes a review list exported from RiskRadar", () => {
    const exported = queueToCsv(card.results.filter((r) => r.level !== "safe"));
    const again = analyzeCsv(exported);
    expect(isRiskRadarExport(exported.split("\n")[0].split(","))).toBe(true);
    expect(again.notice).toBe("riskradar_export");
    expect(again.results).toHaveLength(0);
  });

  it("does not mistake a normal statement for an export", () => {
    expect(card.notice).toBeUndefined();
    expect(card.results.length).toBe(card.rowsRead - card.rowsSkipped);
  });
});

describe("dashboard numbers", () => {
  it("summarizes the sample statement", () => {
    const saved = toSavedCsv("Sample card statement", analyzeCsv(sample("card-transactions.csv")), {});
    const s = computeDashboard(saved, []).csv!;
    expect(s.rowsChecked).toBe(23);
    expect(s.levels).toEqual({ safe: 18, review: 5, block: 0 });
    expect(s.pending).toBe(5);
    expect(s.nextUp[0].title).toContain("BOUTIQUE LUMIERE");
    expect(s.reasons.reduce((n, r) => n + r.count, 0)).toBeGreaterThanOrEqual(5);
  });

  it("counts review statuses and message checks", () => {
    const a = analyzeCsv(sample("store-orders.csv"));
    const queue = a.results.filter((r) => r.level !== "safe");
    const status = { [queue[0].key]: "confirmed fraud", [queue[1].key]: "looks fine" };
    const s = computeDashboard(toSavedCsv("orders", a, status), [
      { at: "2026-12-17T10:00:00Z", score: 67, level: "block", topReason: "Suspicious link" },
      { at: "2026-12-17T09:00:00Z", score: 0, level: "safe", topReason: "" },
    ]);
    expect(s.csv!.confirmed).toBe(1);
    expect(s.csv!.fine).toBe(1);
    expect(s.csv!.pending).toBe(queue.length - 2);
    expect(s.checks.total).toBe(2);
    expect(s.checks.levels).toEqual({ safe: 1, review: 0, block: 1 });
  });

  it("handles no saved data", () => {
    const s = computeDashboard(null, []);
    expect(s.csv).toBeNull();
    expect(s.checks.total).toBe(0);
  });
});

describe("PDF report", () => {
  it("builds a PDF with the summary and every review item", () => {
    const a = analyzeCsv(sample("store-orders.csv"));
    const doc = buildReportPdf(jsPDF, toSavedCsv("Sample store orders", a, {}), new Date("2026-12-17T21:00:00Z"));
    const out = doc.output();
    expect(out.startsWith("%PDF")).toBe(true);
    expect(out).toContain("RiskRadar report");
    expect(out).toContain("Rows to act on");
    expect(out).toContain("To-do list");
    for (const r of a.results.filter((x) => x.level !== "safe")) expect(out).toContain(r.title.slice(0, 12));
  });

  it("lists rows that need a manual check (v3.2)", () => {
    const a = analyzeCsv("Order ID,Customer Email,Total,Date\nA1,a@x.com,50,2026-11-01\nA2,b@x.com,-40,2026-11-02\n");
    const out = buildReportPdf(jsPDF, toSavedCsv("Orders", a, {}), new Date("2026-12-18T18:00:00Z")).output();
    expect(out).toContain("Needs a manual check");
    expect(out).toContain("Negative order total");
    expect(computeDashboard(toSavedCsv("Orders", a, {}), []).csv?.doubtful).toBe(1);
  });
});
