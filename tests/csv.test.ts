import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseAmount, parseCsv, parseDate } from "@/lib/csv/parse";
import { analyzeCsv, merchantKey, queueToCsv } from "@/lib/csv/analyze";

const sample = (f: string) => readFileSync(path.join(__dirname, "..", "public", "samples", f), "utf8");
const byTitle = (a: ReturnType<typeof analyzeCsv>, t: string) => a.results.filter((r) => r.title.includes(t));

describe("CSV parsing", () => {
  it("handles quotes, commas and newlines inside quotes", () => {
    const { headers, rows } = parseCsv('a,b\n"x, y","line1\nline2"\n"say ""hi""",2\r\n');
    expect(headers).toEqual(["a", "b"]);
    expect(rows).toEqual([
      { a: "x, y", b: "line1\nline2" },
      { a: 'say "hi"', b: "2" },
    ]);
  });
  it("reads money and dates in common formats", () => {
    expect(parseAmount("$1,234.50")).toBe(1234.5);
    expect(parseAmount("(45.00)")).toBe(-45);
    expect(parseAmount("-0.99")).toBe(-0.99);
    expect(new Date(parseDate("12/04/2026")).toISOString().slice(0, 10)).toBe("2026-12-04");
    expect(Number.isNaN(parseDate("not a date"))).toBe(true);
  });
  it("normalizes merchant names", () => {
    expect(merchantKey("GREEN MARKET #1021")).toBe("green market");
  });
});

describe("card transactions sample", () => {
  const a = analyzeCsv(sample("card-transactions.csv"));

  it("is detected as transactions and skips the payroll credits", () => {
    expect(a.kind).toBe("transactions");
    expect(a.rowsSkipped).toBe(3);
  });
  it("flags the double charge", () => {
    const hits = byTitle(a, "QUICKEATS").flatMap((r) => r.reasons.map((x) => x.id));
    expect(hits).toContain("duplicate_charge");
  });
  it("flags the tiny test charge, the big purchase, the price rise, the new subscription and the foreign charge", () => {
    const ids = (t: string) => byTitle(a, t).flatMap((r) => r.reasons.map((x) => x.id));
    expect(ids("QX DIGITAL")).toContain("small_test_charge");
    expect(ids("ELECTRO HUB")).toContain("overall_spike");
    expect(ids("STREAMFLIX")).toContain("price_hike");
    expect(ids("FITPRO")).toContain("subscription_new");
    expect(ids("LUMIERE")).toContain("foreign");
  });
  it("leaves regular grocery runs alone", () => {
    for (const r of byTitle(a, "GREEN MARKET")) expect(r.level).toBe("safe");
  });
});

describe("store orders sample", () => {
  const a = analyzeCsv(sample("store-orders.csv"));

  it("is detected as orders", () => expect(a.kind).toBe("orders"));
  it("blocks the burst of orders from a throwaway email shipping abroad", () => {
    for (const r of byTitle(a, "mailinator")) expect(r.level).toBe("block");
  });
  it("flags the chargeback customer and the refund-heavy customer for review", () => {
    for (const r of byTitle(a, "hank.wu")) expect(r.level).not.toBe("safe");
    for (const r of byTitle(a, "dan.park")) expect(r.reasons.map((x) => x.id)).toContain("refund_history");
  });
  it("flags the billing/shipping mismatch", () => {
    expect(byTitle(a, "kai.fox")[0].reasons.map((x) => x.id)).toContain("country_mismatch");
  });
  it("leaves ordinary orders safe", () => {
    for (const t of ["ava.lee", "ben.ortiz", "chloe.kim"]) for (const r of byTitle(a, t)) expect(r.level).toBe("safe");
  });
  it("summary counts add up to the number of orders", () => {
    expect(a.summary.safe + a.summary.review + a.summary.block).toBe(a.results.length);
  });
});

describe("queue export", () => {
  it("writes a header and one line per item, quoting commas", () => {
    const a = analyzeCsv(sample("store-orders.csv"));
    const queue = a.results.filter((r) => r.level !== "safe");
    const csv = queueToCsv(queue).split("\n");
    expect(csv[0]).toBe("row,item,action,date,amount,score,level,top_reason,next_step,status");
    expect(csv.length).toBe(queue.length + 1);
    expect(parseCsv(queueToCsv(queue)).rows[0].status).toBe("pending");
  });
});
