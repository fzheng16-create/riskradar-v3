import { readFileSync } from "fs";
import { describe, expect, test } from "vitest";
import { analyze } from "@/lib/analyze";
import { brandIn, findTerms, siteName } from "@/lib/rules";
import { analyzeCsv, queueToCsv } from "@/lib/csv/analyze";
import { parseAmount, parseDate } from "@/lib/csv/parse";
import { guessKind, isUsLocation, normalizeCountry } from "@/lib/csv/columns";
import { isSavedCheck, isSavedCsv } from "@/lib/store";

const ids = (text: string) => analyze({ text }).hits.map((h) => h.id);

describe("v3.2 message rules: whole words only", () => {
  test("short terms don't match inside longer words", () => {
    expect(findTerms("this is my first order", ["irs"])).toEqual([]);
    expect(findTerms("the team chairs the meeting", ["irs"])).toEqual([]);
    expect(findTerms("the IRS sent a letter", ["irs"])).toEqual(["irs"]);
    expect(findTerms("go to notpaypal.com", ["otp"])).toEqual([]);
    expect(findTerms("your OTP is ready", ["otp"])).toEqual(["otp"]);
  });

  test("ordinary messages stay safe", () => {
    expect(analyze({ text: "Hi, this is my first order, please send the invoice when ready." }).level).toBe("safe");
    expect(analyze({ text: "Our team chairs meeting: please reply with your availability." }).level).toBe("safe");
    expect(ids("Join us at https://groups.google.com/g/neighbors and reply")).not.toContain("suspicious_link");
    expect(ids("Your receipt: https://purchase.example.com/r/123")).not.toContain("suspicious_link");
  });
});

describe("v3.2 link check", () => {
  test("siteName finds the real site name", () => {
    expect(siteName("www.amazon.co.uk")).toBe("amazon");
    expect(siteName("groups.google.com")).toBe("google");
    expect(siteName("paypal.com")).toBe("paypal");
  });

  test("brandIn only matches a brand, not part of a word", () => {
    expect(brandIn("groups.google.com")).toBeUndefined();
    expect(brandIn("secure.amazon-billing.net")).toBe("amazon");
    expect(brandIn("purchase.example.com")).toBeUndefined();
    expect(brandIn("paypal-login.com")).toBe("paypal");
    expect(brandIn("notpaypal.com")).toBe("paypal");
  });

  test("look-alike sites are flagged and real ones aren't", () => {
    expect(ids("Pay here: https://notpaypal.com/login")).toContain("suspicious_link");
    expect(ids("Log in at https://paypal-login.com now")).toContain("suspicious_link");
    expect(ids("Track at https://www.amazon.co.uk/orders")).not.toContain("suspicious_link");
    expect(ids("See https://www.paypal.com/activity")).not.toContain("suspicious_link");
  });
});

describe("v3.2 CSV amounts and dates", () => {
  test("parseAmount reads signs, currency words and blanks", () => {
    expect(parseAmount("$ -45.00")).toBe(-45);
    expect(parseAmount("-$45.00")).toBe(-45);
    expect(parseAmount("($45.00)")).toBe(-45);
    expect(parseAmount("USD 45")).toBe(45);
    expect(parseAmount("1,234.50")).toBe(1234.5);
    expect(parseAmount("N/A")).toBeNaN();
    expect(parseAmount("-")).toBeNaN();
    expect(parseAmount("")).toBeNaN();
  });

  test("parseDate reads US dates with a time", () => {
    expect(new Date(parseDate("12/01/2026 10:30 AM")).toISOString()).toBe("2026-12-01T10:30:00.000Z");
    expect(new Date(parseDate("12/01/2026 10:30 PM")).toISOString()).toBe("2026-12-01T22:30:00.000Z");
    expect(new Date(parseDate("12/1/2026")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(new Date(parseDate("2026-12-01")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(new Date(parseDate("2026-12-01T22:30")).toISOString()).toBe("2026-12-01T22:30:00.000Z");
    expect(parseDate("not a date")).toBeNaN();
  });

  test("rows with a time are no longer skipped", () => {
    const csv = "Date,Description,Amount\n12/01/2026 10:30 AM,Corner Cafe,5.00\n12/02/2026 9:15 PM,Corner Cafe,6.00\n";
    expect(analyzeCsv(csv).results).toHaveLength(2);
  });
});

describe("v3.2 CSV file type and countries", () => {
  test("a bank export with an ID column is still a transaction file", () => {
    expect(guessKind(["ID", "Date", "Description", "Amount"])).toBe("transactions");
    expect(guessKind(["Order ID", "Customer Email", "Total", "Shipping Country"])).toBe("orders");
  });

  test("US places are recognised", () => {
    for (const v of ["", "US", "USA", "United States", "CA", "Los Angeles, CA", "Austin TX", "New York, NY, USA"]) {
      expect(isUsLocation(v), v).toBe(true);
    }
    for (const v of ["London", "Toronto, Canada", "Lagos, Nigeria"]) expect(isUsLocation(v), v).toBe(false);
  });

  test("country names and codes line up", () => {
    expect(normalizeCountry("United States")).toBe(normalizeCountry("US"));
    expect(normalizeCountry("U.S.A.")).toBe(normalizeCountry("us"));
    expect(normalizeCountry("United Kingdom")).toBe(normalizeCountry("GB"));
  });

  test("a US city and state is not called foreign", () => {
    const csv = "Date,Description,Amount,Location\n2026-11-01,Corner Cafe,5.00,\"Los Angeles, CA\"\n2026-11-03,Corner Cafe,6.00,CA\n";
    for (const r of analyzeCsv(csv).results) expect(r.reasons.map((x) => x.id)).toEqual([]);
  });

  test("US and United States are not a country mismatch", () => {
    const csv = "Order ID,Customer Email,Total,Billing Country,Shipping Country,Date\nA1,a@x.com,50,US,United States,2026-11-01\n";
    const row = analyzeCsv(csv).results[0];
    expect(row.reasons.map((x) => x.id)).not.toContain("country_mismatch");
  });
});

describe("v3.2 first order is the earliest one", () => {
  test("a customer's later order is not treated as their first", () => {
    const csv =
      "Order ID,Customer Email,Total,Billing Country,Shipping Country,Date\n" +
      "A1,a@x.com,50,US,US,2026-11-01\nA2,b@x.com,40,US,US,2026-11-02\nA3,c@x.com,45,US,US,2026-11-02\n" +
      "A4,d@x.com,60,US,US,2026-11-02\nA9,e@x.com,300,US,US,2026-12-05\nA8,e@x.com,20,US,US,2026-11-01\n";
    const a9 = analyzeCsv(csv).results.find((r) => r.title.startsWith("A9"))!;
    expect(a9.reasons.map((x) => x.id)).not.toContain("new_customer_high");
  });
});

describe("v3.2 saved data checks", () => {
  test("broken saved data is ignored instead of crashing the Dashboard", () => {
    expect(isSavedCsv(null)).toBe(false);
    expect(isSavedCsv({ fileName: "x.csv" })).toBe(false);
    expect(isSavedCsv({ fileName: "x", savedAt: "t", rowsChecked: 1, summary: {}, queue: [], status: {} })).toBe(false);
    expect(isSavedCheck({ at: "t", score: "high", level: "block", topReason: "x" })).toBe(false);
  });

  test("real saved data passes", () => {
    const a = analyzeCsv("Date,Description,Amount\n2026-11-01,Corner Cafe,5.00\n");
    const saved = {
      fileName: "x.csv", savedAt: new Date().toISOString(), kind: a.kind, rowsChecked: a.results.length,
      summary: a.summary, queue: a.results, status: {},
    };
    expect(isSavedCsv(saved)).toBe(true);
    expect(isSavedCheck({ at: "t", score: 67, level: "block", topReason: "x" })).toBe(true);
  });
});

describe("v3.2 plus and minus signs, and rows for a manual check", () => {
  const issues = (csv: string) => analyzeCsv(csv).doubtful.map((d) => `${d.rowNumber}:${d.issue}`);

  test("a trailing minus means a charge", () => {
    expect(parseAmount("7.00-")).toBe(-7);
    expect(parseAmount("+7.00")).toBe(7);
  });

  test("signed statement: unclear money in goes to a manual check", () => {
    const csv =
      "Date,Description,Amount\n2026-12-01,Corner Cafe,-5\n2026-12-02,Corner Cafe,-6\n2026-12-03,Gadget Depot,49.99\n" +
      "2026-12-04,Refund Gadget World,89.00\n2026-12-05,Corner Cafe refund,50\n2026-12-06,PAYROLL ACME,2000\n" +
      "2026-12-07,Corner Cafe refund,6\n";
    const a = analyzeCsv(csv);
    expect(issues(csv)).toEqual([
      "3:Money in that isn't explained",
      "4:Refund with no matching charge",
      "5:Refund bigger than what was paid",
    ]);
    expect(a.results).toHaveLength(2); // only the two charges are scored
    expect(a.rowsSkipped).toBe(2); // payroll and the small matching refund are normal money in
    expect(a.summary.doubtful).toBe(3);
  });

  test("unreadable, zero or missing values are listed, not dropped", () => {
    const csv =
      "Date,Description,Amount\n2026-12-01,Corner Cafe,-5\n2026-12-02,Corner Cafe,N/A\n2026-12-03,QX Digital,0.00\n" +
      "2026-12-04,,-12\n,Corner Cafe,-4\n2026-12-06,Corner Cafe,\n";
    expect(issues(csv)).toEqual([
      "2:Amount couldn't be read",
      "3:Amount is 0",
      "4:No description",
      "5:Date is missing",
      "6:Amount is missing",
    ]);
  });

  test("a file with no minus signs: a refund is not counted as a charge", () => {
    const csv = "Date,Description,Amount\n2026-12-01,Corner Cafe,5\n2026-12-02,Corner Cafe,6\n2026-12-03,REFUND Corner Cafe,5\n2026-12-04,Corner Cafe,45.00 CR\n";
    const a = analyzeCsv(csv);
    expect(issues(csv)).toEqual(["3:Possible refund or deposit without a sign"]);
    expect(a.results.map((r) => r.rowNumber).sort()).toEqual([1, 2]); // 45.00 CR is money in
  });

  test("separate debit and credit columns", () => {
    const csv = "Date,Description,Debit,Credit\n2026-12-01,Corner Cafe,5.00,\n2026-12-02,Corner Cafe,6.00,\n2026-12-03,Salary,,2000\n2026-12-04,Odd,10,10\n";
    const a = analyzeCsv(csv);
    expect(a.results.map((r) => r.amount)).toEqual(expect.arrayContaining([5, 6]));
    expect(a.results).toHaveLength(2);
    expect(issues(csv)).toEqual(["4:Money in and out on one row"]);
  });

  test("a Type column that disagrees with the sign", () => {
    const csv = "Date,Description,Type,Amount\n2026-12-01,Corner Cafe,Sale,-5.00\n2026-12-02,Corner Cafe,Sale,-6.00\n2026-12-03,Corner Cafe,Return,6.00\n2026-12-04,Corner Cafe,Return,-9.00\n";
    expect(issues(csv)).toEqual(["4:Sign and type don't match"]);
  });

  test("orders: negative, zero, missing and unreadable totals are listed, never flipped", () => {
    const csv = "Order ID,Customer Email,Total,Date\nA1,a@x.com,50,2026-11-01\nA2,b@x.com,-40,2026-11-02\nA3,c@x.com,0,2026-11-02\nA4,d@x.com,,2026-11-02\nA5,e@x.com,abc,2026-11-02\n";
    const a = analyzeCsv(csv);
    expect(a.results).toHaveLength(1);
    expect(issues(csv)).toEqual(["2:Negative order total", "3:Order total is 0", "4:Order total is missing", "5:Order total couldn't be read"]);
  });

  test("manual-check rows are in the exported CSV and survive saving", () => {
    const csv = "Date,Description,Amount\n2026-12-01,Corner Cafe,-5\n2026-12-02,=HYPERLINK(1),N/A\n";
    const a = analyzeCsv(csv);
    const out = queueToCsv([], {}, a.doubtful);
    expect(out).toContain("manual check");
    expect(out).toContain("'=HYPERLINK(1)");
    const saved = { fileName: "x", savedAt: "t", kind: a.kind, rowsChecked: 1, summary: a.summary, queue: [], doubtful: a.doubtful, status: {} };
    expect(isSavedCsv(saved)).toBe(true);
    expect(isSavedCsv({ ...saved, doubtful: [{ bad: true }] })).toBe(false);
  });

  test("the samples have nothing for a manual check, so the demo numbers stay the same", () => {
    for (const f of ["card-transactions.csv", "store-orders.csv"]) {
      expect(analyzeCsv(readFileSync(`public/samples/${f}`, "utf8")).doubtful).toEqual([]);
    }
  });
});
