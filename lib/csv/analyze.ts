// CSV risk check for two kinds of file:
//   - "transactions": a card or bank statement (people, freelancers)
//   - "orders": a store's order export (small sellers)
// Runs entirely in the browser: the file is never uploaded to a server.
// All thresholds are generic and documented here; none come from any company's internal rules.

import { combineScore, contributions, levelFor } from "../score";
import type { RiskLevel } from "../types";
import { parseAmount, parseCsv, parseDate, type CsvRow } from "./parse";
import { findColumn, guessKind, isYes, ORDER_COLUMNS, TRANSACTION_COLUMNS } from "./columns";
import type { CsvAnalysis, CsvKind, RowHit, RowResult } from "./types";

const DAY = 24 * 60 * 60 * 1000;
const HOME_COUNTRIES = ["us", "usa", "united states", "united states of america"];
const DISPOSABLE_DOMAINS = ["mailinator.com", "tempmail.com", "10minutemail.com", "guerrillamail.com", "yopmail.com", "trashmail.com"];

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (n: number) => USD.format(n);
const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const fmtDate = (t: number) => (Number.isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10));
const isHome = (c: string) => c === "" || HOME_COUNTRIES.includes(c.toLowerCase());

/** "NETFLIX.COM 866-579 CA" and "Netflix.com" -> "netflix.com" */
export function merchantKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[*#]/g, " ")
    .replace(/\b\d[\d-]{3,}\b/g, " ") // reference numbers, phone numbers
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 2)
    .join(" ");
}

// ---------- transactions ----------

interface Txn {
  rowNumber: number;
  date: number;
  merchant: string;
  key: string;
  amount: number;
  currency: string;
  country: string;
}

const TXN_ADVICE: Record<string, string> = {
  duplicate_charge: "Check your bank app. If you were charged twice, ask the merchant or your bank to reverse one.",
  small_test_charge: "If you don't know this merchant, call your bank to block the card. Small test charges often come before big ones.",
  merchant_spike: "Compare with your receipt. If you didn't agree to this amount, dispute it with your bank.",
  overall_spike: "Make sure you made this purchase. If not, dispute it with your bank.",
  price_hike: "Check the merchant's email or account page for a price change. Cancel if you didn't agree to it.",
  subscription_new: "Check if a free trial turned into a paid plan. Cancel in your account settings if you don't want it.",
  new_merchant: "Make sure you recognize this merchant.",
  foreign: "If you weren't abroad or shopping on a foreign site, ask your bank about this charge.",
};

function txnHits(t: Txn, earlier: Txn[], allAmounts: number[], fileStart: number): RowHit[] {
  const hits: RowHit[] = [];
  const sameMerchant = earlier.filter((e) => e.key === t.key);

  const dup = sameMerchant.find((e) => e.amount === t.amount && Math.abs(t.date - e.date) <= 3 * DAY);
  if (dup) {
    hits.push({
      id: "duplicate_charge",
      label: "Possible double charge",
      weight: 0.4,
      explanation:
        fmtDate(dup.date) === fmtDate(t.date)
          ? `${t.merchant} charged ${money(t.amount)} twice on ${fmtDate(t.date)} (rows ${dup.rowNumber} and ${t.rowNumber}).`
          : `${t.merchant} charged ${money(t.amount)} on ${fmtDate(dup.date)} and again on ${fmtDate(t.date)} (rows ${dup.rowNumber} and ${t.rowNumber}).`,
    });
  }

  if (t.amount < 2 && sameMerchant.length === 0) {
    hits.push({
      id: "small_test_charge",
      label: "Tiny charge from a new merchant",
      weight: 0.35,
      explanation: `A ${money(t.amount)} charge from ${t.merchant}, a merchant not seen earlier in this file. Stolen cards are often tested with small charges.`,
    });
  }

  if (sameMerchant.length >= 2) {
    const usual = median(sameMerchant.map((e) => e.amount));
    if (usual > 0 && t.amount >= 3 * usual) {
      hits.push({
        id: "merchant_spike",
        label: "Much more than usual at this merchant",
        weight: 0.35,
        explanation: `${money(t.amount)} at ${t.merchant}, where you usually spend about ${money(usual)} (${(t.amount / usual).toFixed(1)}x).`,
      });
    }
    // Recurring charge whose price went up
    const last = sameMerchant[sameMerchant.length - 1];
    const prev = sameMerchant[sameMerchant.length - 2];
    const recurring = Math.abs(last.amount - prev.amount) <= 0.01 * Math.max(last.amount, 1);
    if (recurring && t.amount > last.amount * 1.2 && t.amount < 3 * usual) {
      hits.push({
        id: "price_hike",
        label: "Recurring charge went up",
        weight: 0.3,
        explanation: `${t.merchant} usually charges ${money(last.amount)}, but this charge is ${money(t.amount)}.`,
      });
    }
  } else {
    const overall = median(allAmounts);
    if (overall > 0 && t.amount >= 5 * overall && t.amount >= 100) {
      hits.push({
        id: "overall_spike",
        label: "Much bigger than your usual purchases",
        weight: 0.25,
        explanation: `${money(t.amount)} is ${(t.amount / overall).toFixed(1)}x your typical charge of ${money(overall)} in this file.`,
      });
    }
  }

  if (sameMerchant.length === 0 && /subscri|membership|monthly|renew|trial|premium/i.test(t.merchant)) {
    hits.push({
      id: "subscription_new",
      label: "New subscription-like charge",
      weight: 0.25,
      explanation: `First charge from "${t.merchant}" in this file, and the name looks like a subscription.`,
    });
  } else if (sameMerchant.length === 0 && t.date - fileStart > 30 * DAY) {
    hits.push({
      id: "new_merchant",
      label: "Merchant not seen before",
      weight: 0.15,
      explanation: `${t.merchant} first appears on ${fmtDate(t.date)}, after a month of other activity in this file.`,
    });
  }

  const foreignCurrency = t.currency !== "" && t.currency.toUpperCase() !== "USD";
  if (foreignCurrency || !isHome(t.country) || /\b(intl|international|foreign|fx)\b/i.test(t.merchant)) {
    const what = foreignCurrency ? `paid in ${t.currency.toUpperCase()}` : !isHome(t.country) ? `merchant in ${t.country}` : "marked as international";
    hits.push({ id: "foreign", label: "International charge", weight: 0.2, explanation: `${t.merchant}: ${what}.` });
  }

  return hits;
}

function analyzeTransactions(rows: CsvRow[], headers: string[]): Omit<CsvAnalysis, "summary"> {
  const col = {
    date: findColumn(headers, [...TRANSACTION_COLUMNS.date]),
    merchant: findColumn(headers, [...TRANSACTION_COLUMNS.merchant]),
    amount: findColumn(headers, [...TRANSACTION_COLUMNS.amount]),
    currency: findColumn(headers, [...TRANSACTION_COLUMNS.currency]),
    country: findColumn(headers, [...TRANSACTION_COLUMNS.country]),
  };

  const parsed = rows.map((r, i) => ({
    rowNumber: i + 1,
    date: parseDate(col.date ? r[col.date] : undefined),
    merchant: col.merchant ? r[col.merchant] : "",
    amount: parseAmount(col.amount ? r[col.amount] : undefined),
    currency: col.currency ? r[col.currency] : "",
    country: col.country ? r[col.country] : "",
  }));

  // Banks write charges as negative numbers when credits are positive. If any row is negative,
  // only negative rows are charges; otherwise every row is a charge.
  const valid = parsed.filter((p) => !Number.isNaN(p.date) && !Number.isNaN(p.amount) && p.amount !== 0 && p.merchant);
  const signedCharges = valid.some((p) => p.amount < 0);
  const charges: Txn[] = valid
    .filter((p) => (signedCharges ? p.amount < 0 : true))
    .map((p) => ({ ...p, amount: Math.abs(p.amount), key: merchantKey(p.merchant) }))
    .sort((a, b) => a.date - b.date || a.rowNumber - b.rowNumber);

  const amounts = charges.map((c) => c.amount);
  const fileStart = charges[0]?.date ?? 0;
  const results: RowResult[] = charges.map((t, idx) => {
    const hits = txnHits(t, charges.slice(0, idx), amounts, fileStart);
    return toResult(hits, {
      rowNumber: t.rowNumber,
      key: String(t.rowNumber),
      title: t.merchant,
      amount: t.amount,
      date: fmtDate(t.date),
      adviceFor: (id) => TXN_ADVICE[id],
      safeAdvice: "Nothing unusual found.",
    });
  });

  return { kind: "transactions", rowsRead: rows.length, rowsSkipped: rows.length - charges.length, columns: col, results };
}

// ---------- orders ----------

const ORDER_ADVICE: Record<string, string> = {
  chargeback_history: "Hold this order and contact the customer before shipping. This customer disputed a past payment.",
  refund_history: "Review before shipping. Consider asking for signature on delivery or a return-to-sender policy.",
  velocity: "Check whether these orders are real before shipping all of them.",
  country_mismatch: "Confirm the order with the customer by email before shipping.",
  high_amount: "Check the customer's details before shipping a large order.",
  disposable_email: "Ask the customer to confirm with a regular email address.",
  new_customer_high: "For a first order this large, confirm the customer's details first.",
  new_device: "Usually fine on its own. Check together with any other warnings.",
  cross_border: "Check that you can ship there and that the address is complete.",
};

interface Order {
  rowNumber: number;
  id: string;
  date: number;
  customer: string;
  amount: number;
  billing: string;
  shipping: string;
  status: string;
  newDevice: boolean;
  newCustomerCol?: boolean;
}

function analyzeOrders(rows: CsvRow[], headers: string[]): Omit<CsvAnalysis, "summary"> {
  const col = {
    orderId: findColumn(headers, [...ORDER_COLUMNS.orderId]),
    date: findColumn(headers, [...ORDER_COLUMNS.date]),
    customer: findColumn(headers, [...ORDER_COLUMNS.customer]),
    amount: findColumn(headers, [...ORDER_COLUMNS.amount]),
    billingCountry: findColumn(headers, [...ORDER_COLUMNS.billingCountry]),
    shippingCountry: findColumn(headers, [...ORDER_COLUMNS.shippingCountry]),
    status: findColumn(headers, [...ORDER_COLUMNS.status]),
    newDevice: findColumn(headers, [...ORDER_COLUMNS.newDevice]),
    newCustomer: findColumn(headers, [...ORDER_COLUMNS.newCustomer]),
  };
  const get = (r: CsvRow, c?: string) => (c ? r[c] ?? "" : "");

  const orders: Order[] = rows
    .map((r, i) => ({
      rowNumber: i + 1,
      id: get(r, col.orderId) || `row ${i + 1}`,
      date: parseDate(get(r, col.date)),
      customer: get(r, col.customer).toLowerCase(),
      amount: Math.abs(parseAmount(get(r, col.amount))),
      billing: get(r, col.billingCountry),
      shipping: get(r, col.shippingCountry),
      status: get(r, col.status).toLowerCase(),
      newDevice: isYes(get(r, col.newDevice)),
      newCustomerCol: col.newCustomer ? isYes(get(r, col.newCustomer)) : undefined,
    }))
    .filter((o) => !Number.isNaN(o.amount) && o.amount > 0);

  const typical = median(orders.map((o) => o.amount));
  const byCustomer = new Map<string, Order[]>();
  for (const o of orders) {
    if (!o.customer) continue;
    byCustomer.set(o.customer, [...(byCustomer.get(o.customer) ?? []), o]);
  }

  const results = orders.map((o) => {
    const hits: RowHit[] = [];
    const mine = o.customer ? byCustomer.get(o.customer) ?? [] : [];

    const disputes = mine.filter((x) => /chargeback|dispute/.test(x.status));
    if (disputes.length > 0) {
      hits.push({
        id: "chargeback_history",
        label: "Customer has a chargeback",
        weight: 0.45,
        explanation: `${o.customer} has ${disputes.length} disputed order(s) in this file (${disputes.map((d) => d.id).join(", ")}).`,
      });
    }

    const refunds = mine.filter((x) => /refund/.test(x.status));
    if (refunds.length >= 2) {
      hits.push({
        id: "refund_history",
        label: "Frequent refunds",
        weight: 0.35,
        explanation: `${o.customer} has ${refunds.length} refunded orders in this file (${refunds.map((d) => d.id).join(", ")}).`,
      });
    }

    if (!Number.isNaN(o.date)) {
      const sameDay = mine.filter((x) => !Number.isNaN(x.date) && Math.abs(x.date - o.date) <= DAY);
      if (sameDay.length >= 3) {
        hits.push({
          id: "velocity",
          label: "Many orders in a short time",
          weight: 0.3,
          explanation: `${o.customer} placed ${sameDay.length} orders within 24 hours, counting this one.`,
        });
      }
    }

    if (o.billing && o.shipping && o.billing.toLowerCase() !== o.shipping.toLowerCase()) {
      hits.push({
        id: "country_mismatch",
        label: "Billing and shipping countries differ",
        weight: 0.3,
        explanation: `Billed in ${o.billing} but shipping to ${o.shipping}.`,
      });
    } else if (o.shipping && !isHome(o.shipping)) {
      hits.push({ id: "cross_border", label: "Ships abroad", weight: 0.15, explanation: `Shipping to ${o.shipping}.` });
    }

    if (typical > 0 && o.amount >= 3 * typical) {
      hits.push({
        id: "high_amount",
        label: "Much larger than a typical order",
        weight: 0.3,
        explanation: `${money(o.amount)} is ${(o.amount / typical).toFixed(1)}x your typical order of ${money(typical)}.`,
      });
    }

    const isNew = o.newCustomerCol ?? (mine.length > 0 && mine[0] === o);
    if (isNew && typical > 0 && o.amount >= 2 * typical) {
      hits.push({
        id: "new_customer_high",
        label: "Large first order",
        weight: 0.2,
        explanation: `First order from ${o.customer || "this customer"} and it's ${money(o.amount)}.`,
      });
    }

    const domain = o.customer.split("@")[1];
    if (domain && DISPOSABLE_DOMAINS.includes(domain)) {
      hits.push({ id: "disposable_email", label: "Throwaway email address", weight: 0.25, explanation: `${domain} is a temporary email service.` });
    }

    if (o.newDevice) {
      hits.push({ id: "new_device", label: "New device", weight: 0.15, explanation: "The order came from a device not seen before." });
    }

    return toResult(hits, {
      rowNumber: o.rowNumber,
      key: String(o.rowNumber),
      title: `${o.id}${o.customer ? ` · ${o.customer}` : ""}`,
      amount: o.amount,
      date: fmtDate(o.date),
      adviceFor: (id) => ORDER_ADVICE[id],
      safeAdvice: "Okay to fulfil.",
    });
  });

  return { kind: "orders", rowsRead: rows.length, rowsSkipped: rows.length - orders.length, columns: col, results };
}

// ---------- shared ----------

function toResult(
  hits: RowHit[],
  meta: { rowNumber: number; key: string; title: string; amount: number; date: string; adviceFor: (id: string) => string | undefined; safeAdvice: string },
): RowResult {
  const score = combineScore(hits);
  const level: RiskLevel = levelFor(score);
  const reasons = contributions(hits).map(({ hit, points }) => ({ ...hit, points }));
  return {
    rowNumber: meta.rowNumber,
    key: meta.key,
    title: meta.title,
    amount: meta.amount,
    date: meta.date,
    score,
    level,
    reasons,
    advice: reasons.length > 0 ? meta.adviceFor(reasons[0].id) ?? meta.safeAdvice : meta.safeAdvice,
  };
}

/** A review list this app exported (Download CSV) has these columns. It holds results, not raw data. */
export function isRiskRadarExport(headers: string[]): boolean {
  const h = headers.map((x) => x.trim().toLowerCase());
  return ["score", "level", "top_reason", "next_step"].every((c) => h.includes(c));
}

export function analyzeCsv(text: string, kind?: CsvKind): CsvAnalysis {
  const { headers, rows } = parseCsv(text);
  if (isRiskRadarExport(headers)) {
    return {
      kind: kind ?? "transactions",
      rowsRead: rows.length,
      rowsSkipped: rows.length,
      columns: {},
      results: [],
      summary: { safe: 0, review: 0, block: 0, topReasons: [] },
      notice: "riskradar_export",
    };
  }
  const k = kind ?? guessKind(headers);
  const base = k === "orders" ? analyzeOrders(rows, headers) : analyzeTransactions(rows, headers);

  const counts = { safe: 0, review: 0, block: 0 };
  const reasonCounts = new Map<string, number>();
  for (const r of base.results) {
    counts[r.level]++;
    for (const reason of r.reasons) reasonCounts.set(reason.label, (reasonCounts.get(reason.label) ?? 0) + 1);
  }

  return {
    ...base,
    results: [...base.results].sort((a, b) => b.score - a.score || a.rowNumber - b.rowNumber),
    summary: {
      ...counts,
      topReasons: [...reasonCounts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
    },
  };
}

/** The review queue as a CSV the user can download. */
export function queueToCsv(results: RowResult[], status: Record<string, string> = {}): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["row", "item", "date", "amount", "score", "level", "top_reason", "next_step", "status"];
  const lines = results.map((r) =>
    [r.rowNumber, r.title, r.date, r.amount.toFixed(2), r.score, r.level, r.reasons[0]?.label ?? "", r.advice, status[r.key] ?? "pending"]
      .map(esc)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}
