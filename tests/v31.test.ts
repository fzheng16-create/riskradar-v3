import { describe, expect, test, beforeEach } from "vitest";
import { safeCell } from "@/lib/csv/analyze";
import { checkRateLimit, resetRateLimit, LIMIT, WINDOW_MS } from "@/lib/rateLimit";
import { POST } from "@/app/api/analyze/route";

describe("CSV export cells", () => {
  test("text that a spreadsheet would run as a formula gets an apostrophe", () => {
    expect(safeCell("=HYPERLINK(\"http://x.example\")")).toBe("'=HYPERLINK(\"http://x.example\")");
    expect(safeCell("+1 shop")).toBe("'+1 shop");
    expect(safeCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(safeCell("-cmd")).toBe("'-cmd");
  });
  test("numbers and normal text are unchanged", () => {
    expect(safeCell("-12.50")).toBe("-12.50");
    expect(safeCell(42)).toBe("42");
    expect(safeCell(-3)).toBe("-3");
    expect(safeCell("Corner Cafe")).toBe("Corner Cafe");
  });
});

describe("rate limit", () => {
  beforeEach(() => resetRateLimit());
  test("blocks after the limit and resets after the window", () => {
    for (let i = 0; i < LIMIT; i++) expect(checkRateLimit("a", 1000).ok).toBe(true);
    const blocked = checkRateLimit("a", 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBe(60);
    expect(checkRateLimit("b", 1000).ok).toBe(true);
    expect(checkRateLimit("a", 1000 + WINDOW_MS).ok).toBe(true);
  });
  test("the API answers 429 when a caller sends too many checks", async () => {
    const req = () =>
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
        body: JSON.stringify({ text: "hello" }),
      });
    for (let i = 0; i < LIMIT; i++) expect((await POST(req())).status).toBe(200);
    expect((await POST(req())).status).toBe(429);
  });
});
