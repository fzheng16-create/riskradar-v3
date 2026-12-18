// v3.3: results lead with a plain decision and concrete steps; the score is only a reference.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyze } from "@/lib/analyze";
import { SAMPLES } from "@/data/samples";
import { analyzeCsv, queueToCsv } from "@/lib/csv/analyze";
import { computeDashboard } from "@/lib/dashboard";
import { actionOf, rowAction, todoList, VERDICT } from "@/lib/actions";
import { toSavedCsv } from "@/lib/store";
import { parseCsv } from "@/lib/csv/parse";

const sample = (name: string) => readFileSync(`public/samples/${name}`, "utf8");
const byName = (n: string) => SAMPLES.find((s) => s.name === n)!.input;

describe("message verdict and steps", () => {
  it("a likely scam says stop, with numbered steps ending in report and delete", () => {
    const r = analyze(byName("Fake delivery text"));
    expect(r.level).toBe("block");
    expect(r.verdict.title).toBe("Stop. Don't pay, click or reply.");
    expect(r.steps.length).toBeGreaterThanOrEqual(2);
    expect(r.steps.length).toBeLessThanOrEqual(3);
    expect(r.steps[0]).toMatch(/Don't tap the link/);
    expect(r.steps.at(-1)).toMatch(/Report it as junk/);
  });

  it("a review result says pause and gives specific checks", () => {
    const r = analyze(byName("Fake subscription renewal"));
    expect(r.level).toBe("review");
    expect(r.verdict.title).toBe("Pause. Check before you act.");
    expect(r.steps[0]).toMatch(/bank app/);
  });

  it("a safe result says no warning signs and one step", () => {
    const r = analyze(byName("Friend dinner split"));
    expect(r.verdict).toEqual(VERDICT.safe);
    expect(r.steps).toHaveLength(1);
  });

  it("every sample has a verdict and 1 to 3 steps, and scores are unchanged", () => {
    const scores = Object.fromEntries(SAMPLES.map((s) => [s.name, analyze(s.input).score]));
    expect(scores["Fake delivery text"]).toBe(67);
    expect(scores["Friend dinner split"]).toBe(0);
    for (const s of SAMPLES) {
      const r = analyze(s.input);
      expect(r.verdict.title.length).toBeGreaterThan(0);
      expect(r.steps.length).toBeGreaterThanOrEqual(1);
      expect(r.steps.length).toBeLessThanOrEqual(3);
    }
  });
});

describe("row actions", () => {
  it("orders: block rows say don't ship, safe rows say okay to ship", () => {
    const a = analyzeCsv(sample("store-orders.csv"));
    for (const r of a.results) {
      if (r.level === "block") expect(r.action).toBe("Don't ship yet");
      if (r.level === "safe") expect(r.action).toBe("Okay to ship");
    }
  });

  it("card statement: a double charge says ask for a refund, a tiny new charge says call your bank", () => {
    const a = analyzeCsv(sample("card-transactions.csv"));
    const find = (t: string) => a.results.find((r) => r.title === t)!;
    expect(find("QUICKEATS DELIVERY").action).toBe("Ask for a refund");
    expect(find("QX DIGITAL SVCS").action).toBe("Call your bank");
    expect(find("STREAMFLIX.COM").action).toBe("Check the price change");
  });

  it("rows saved by older versions get an action too", () => {
    const old = { level: "review" as const, reasons: [{ id: "velocity", label: "", weight: 0.3, explanation: "", points: 30 }] };
    expect(actionOf("orders", old)).toBe("Hold and verify");
    expect(rowAction("transactions", "safe")).toBe("No action");
  });
});

describe("to-do list", () => {
  it("groups pending store orders by action, most urgent first", () => {
    const todo = computeDashboard(toSavedCsv("orders", analyzeCsv(sample("store-orders.csv")), {}), []).csv!.todo;
    expect(todo[0]).toEqual({ action: "Don't ship yet", count: 4, level: "block" });
    expect(todo.reduce((n, t) => n + t.count, 0)).toBe(9);
  });

  it("drops rows once they have a status and adds manual checks last", () => {
    const a = analyzeCsv(readFileSync("validation/v32-store-orders.csv", "utf8"));
    const blockRow = a.results.find((r) => r.level === "block")!;
    const todo = computeDashboard(toSavedCsv("v", a, { [blockRow.key]: "confirmed fraud" }), []).csv!.todo;
    expect(todo.find((t) => t.action === "Don't ship yet")).toBeUndefined();
    expect(todo.at(-1)).toEqual({ action: "Check by hand", count: 2, level: "manual" });
  });

  it("is empty when nothing is pending", () => {
    expect(todoList("orders", [], 0)).toEqual([]);
  });
});

describe("CSV export", () => {
  it("has an action column for scored and manual rows", () => {
    const a = analyzeCsv(readFileSync("validation/v32-store-orders.csv", "utf8"));
    const rows = parseCsv(queueToCsv(a.results.filter((r) => r.level !== "safe"), {}, a.doubtful)).rows;
    expect(rows.map((r) => r.action)).toEqual(["Don't ship yet", "Verify customer", "Check by hand", "Check by hand"]);
  });
});
