// CSV risk check for two kinds of file:
//   - "transactions": a card or bank statement (people, freelancers)
//   - "orders": a store's order export (small sellers)
// Runs entirely in the browser: the file is never uploaded to a server.
// All thresholds are generic and documented here; none come from any company's internal rules.

import { combineScore, contributions, levelFor } from "../score";
import type { RiskLevel } from "../types";
import { MANUAL_ACTION, rowAction } from "../actions";
import type { Watched } from "../feedback";
import { amountDirection, parseAmount, parseCsv, parseDate, type CsvRow } from "./parse";
import { findColumn, guessKind, isUsLocation, isYes, normalizeCountry, ORDER_COLUMNS, TRANSACTION_COLUMNS } from "./columns";
import type { CsvAnalysis, CsvKind, DoubtfulRow, RowHit, RowResult } from "./types";

const DAY = 24 * 60 * 60 * 1000;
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
/** A country cell: empty or the US counts as home. "CA" here means Canada. */
const isHomeCountry = (c: string) => c.trim() === "" || normalizeCountry(c) === "us";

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

// ---------- rows that need a person ----------

const REFUND_WORDS = /\b(refund(ed)?|return(ed)?|reversal|reversed|chargeback|credit)\b/gi;
const MONEY_IN_WORDS =
  /\b(payroll|salary|direct dep(osit)?|deposit|interest|cash ?back|dividend|payment (received|thank you)|thank you|autopay payment|transfer from|zelle from|venmo from)\b/i;
const looksLikeRefund = (s: string) => new RegExp(REFUND_WORDS.source, "i").test(s);
const looksLikeMoneyIn = (s: string) => looksLikeRefund(s) || MONEY_IN_WORDS.test(s);

const shown = (raw: string) => (raw ? `"${raw}"` : "blank");
type Doubt = (rawAmount: string, rawDate: string) => { issue: string; explanation: string; advice: string };
const CHECK_STATEMENT = "Find this line in your bank or card app and check the amount and whether money went in or out.";
const DOUBT: Record<string, Doubt> = {
  missing_amount: () => ({ issue: "Amount is missing", explanation: "This row has no amount.", advice: CHECK_STATEMENT }),
  bad_amount: (a) => ({ issue: "Amount couldn't be read", explanation: `The amount is ${shown(a)}, which isn't a number.`, advice: CHECK_STATEMENT }),
  zero_amount: (a) => ({
    issue: "Amount is 0",
    explanation: `The amount is ${shown(a)}. A $0 charge can be a card check that comes before a real charge.`,
    advice: "If you don't know this merchant, ask your bank whether the card was checked.",
  }),
  missing_date: () => ({ issue: "Date is missing", explanation: "This row has no date, so it can't be compared with other charges.", advice: CHECK_STATEMENT }),
  bad_date: (_a, d) => ({ issue: "Date couldn't be read", explanation: `The date is ${shown(d)}.`, advice: CHECK_STATEMENT }),
  missing_description: () => ({ issue: "No description", explanation: "This row has an amount but no merchant or description.", advice: CHECK_STATEMENT }),
  both_columns: (a) => ({
    issue: "Money in and out on one row",
    explanation: `Both the money-out and money-in columns have an amount (${a}).`,
    advice: CHECK_STATEMENT,
  }),
  sign_conflict: (a) => ({
    issue: "Sign and type don't match",
    explanation: `The amount ${shown(a)} and the row's type say different things about whether money went in or out.`,
    advice: CHECK_STATEMENT,
  }),
  unsigned_money_in: (a) => ({
    issue: "Possible refund or deposit without a sign",
    explanation: `This file has no minus signs, so ${shown(a)} would count as a charge, but the description reads like money coming in.`,
    advice: "Check in your bank app whether this was money in or out.",
  }),
  unexplained_money_in: (a) => ({
    issue: "Money in that isn't explained",
    explanation: `In this file charges are negative, so ${shown(a)} counts as money in, but the description doesn't read like a refund, deposit or payment.`,
    advice: "Check whether this was really money in. If it was a charge, it may have the wrong sign in the file.",
  }),
  refund_no_charge: (a) => ({
    issue: "Refund with no matching charge",
    explanation: `A refund of ${shown(a)} with no charge from this merchant in the file.`,
    advice: "Make sure you expected this refund. Scammers sometimes send money 'by mistake' and then ask you to send it back.",
  }),
  refund_too_big: (a) => ({
    issue: "Refund bigger than what was paid",
    explanation: `The refund of ${shown(a)} is more than all charges from this merchant in the file.`,
    advice: "Check with the merchant before you spend or send this money. An overpaid refund can be reversed later.",
  }),
  negative_total: (a) => ({
    issue: "Negative order total",
    explanation: `The order total is ${shown(a)}. A negative total is usually a refund or a data error, not a sale.`,
    advice: "Check this order in your store's admin before you ship anything.",
  }),
  zero_total: (a) => ({
    issue: "Order total is 0",
    explanation: `The order total is ${shown(a)}.`,
    advice: "Make sure a discount code or gift card explains it before you ship.",
  }),
  missing_total: () => ({ issue: "Order total is missing", explanation: "This order has no total.", advice: "Check this order in your store's admin." }),
  bad_total: (a) => ({ issue: "Order total couldn't be read", explanation: `The total is ${shown(a)}.`, advice: "Check this order in your store's admin." }),
};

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
  watchlist: "You marked this merchant as fraud before. Dispute the charge with your bank and ask about a new card.",
};

function txnHits(t: Txn, earlier: Txn[], allAmounts: number[], fileStart: number, isHome: (c: string) => boolean): RowHit[] {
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

const watchDate = (w: Watched) => w.addedAt.slice(0, 10);

function analyzeTransactions(rows: CsvRow[], headers: string[], watched: Watched[] = []): Omit<CsvAnalysis, "summary"> {
  const watchedMerchants = new Map(watched.filter((w) => w.kind === "merchant").map((w) => [w.key, w]));
  const col = {
    date: findColumn(headers, [...TRANSACTION_COLUMNS.date]),
    merchant: findColumn(headers, [...TRANSACTION_COLUMNS.merchant]),
    amount: findColumn(headers, [...TRANSACTION_COLUMNS.amount]),
    debit: findColumn(headers, [...TRANSACTION_COLUMNS.debit]),
    credit: findColumn(headers, [...TRANSACTION_COLUMNS.credit]),
    type: findColumn(headers, [...TRANSACTION_COLUMNS.type]),
    currency: findColumn(headers, [...TRANSACTION_COLUMNS.currency]),
    country: findColumn(headers, [...TRANSACTION_COLUMNS.country]),
  };
  const get = (r: CsvRow, c?: string) => (c ? (r[c] ?? "").trim() : "");
  // Two columns, one for money out and one for money in, instead of one signed Amount column.
  const split = !!(col.debit && col.credit && col.debit !== col.credit);
  const doubtful: DoubtfulRow[] = [];
  const doubt = (row: number, title: string, rawAmount: string, rawDate: string, id: keyof typeof DOUBT) =>
    doubtful.push({ rowNumber: row, key: `d${row}`, title: title || `Row ${row}`, rawAmount, rawDate, ...DOUBT[id](rawAmount, rawDate) });

  interface Line {
    rowNumber: number;
    date: number;
    rawDate: string;
    merchant: string;
    amount: number; // signed as written
    rawAmount: string;
    /** What the file says about direction, from a Type column, CR/DR, or which column the amount is in. */
    stated?: "in" | "out";
    currency: string;
    country: string;
  }
  const lines: Line[] = [];
  let blank = 0;

  rows.forEach((r, i) => {
    const rowNumber = i + 1;
    const merchant = get(r, col.merchant);
    const rawDate = get(r, col.date);
    let rawAmount = get(r, col.amount);
    let stated = amountDirection(get(r, col.type));

    if (split) {
      const out = get(r, col.debit);
      const inn = get(r, col.credit);
      const hasOut = /\d/.test(out) && parseAmount(out) !== 0;
      const hasIn = /\d/.test(inn) && parseAmount(inn) !== 0;
      if (hasOut && hasIn) {
        doubt(rowNumber, merchant, `${out} / ${inn}`, rawDate, "both_columns");
        return;
      }
      rawAmount = hasIn ? inn : out;
      if (hasOut || hasIn) stated = hasIn ? "in" : "out";
    }
    stated = amountDirection(rawAmount.replace(/[\d.,$()\s+-]/g, " ")) ?? stated;

    if (!merchant && !rawAmount && !rawDate) {
      blank++;
      return;
    }
    const amount = parseAmount(rawAmount);
    if (!rawAmount) return doubt(rowNumber, merchant, rawAmount, rawDate, "missing_amount");
    if (Number.isNaN(amount)) return doubt(rowNumber, merchant, rawAmount, rawDate, "bad_amount");
    if (amount === 0) return doubt(rowNumber, merchant, rawAmount, rawDate, "zero_amount");
    const date = parseDate(rawDate);
    if (Number.isNaN(date)) return doubt(rowNumber, merchant, rawAmount, rawDate, rawDate ? "bad_date" : "missing_date");
    if (!merchant) return doubt(rowNumber, merchant, rawAmount, rawDate, "missing_description");
    lines.push({ rowNumber, date, rawDate, merchant, amount, rawAmount, stated, currency: get(r, col.currency), country: get(r, col.country) });
  });

  // Which way does this file write charges? If any row is negative (and nothing else says otherwise),
  // charges are negative and positive rows are money in. Otherwise every row is a charge.
  const signedCharges = !split && lines.some((l) => l.amount < 0);
  const charges: Txn[] = [];
  const moneyIn: Line[] = [];
  for (const l of lines) {
    let dir: "in" | "out";
    if (l.stated) {
      dir = l.stated;
      // The sign and the label disagree, e.g. Type says Credit but the amount is negative.
      const signSays = signedCharges ? (l.amount < 0 ? "out" : "in") : undefined;
      if (signSays && signSays !== dir) {
        doubt(l.rowNumber, l.merchant, l.rawAmount, l.rawDate, "sign_conflict");
        continue;
      }
    } else if (signedCharges) {
      dir = l.amount < 0 ? "out" : "in";
    } else {
      // No minus signs anywhere: a row that reads like a refund or deposit would be counted as a charge.
      if (looksLikeMoneyIn(l.merchant)) {
        doubt(l.rowNumber, l.merchant, l.rawAmount, l.rawDate, "unsigned_money_in");
        continue;
      }
      dir = "out";
    }
    if (dir === "in") moneyIn.push(l);
    else charges.push({ ...l, amount: Math.abs(l.amount), key: merchantKey(l.merchant) });
  }
  charges.sort((a, b) => a.date - b.date || a.rowNumber - b.rowNumber);

  // Money in: a positive amount that doesn't read as a refund, deposit or payment may be a charge
  // with the wrong sign. A refund with no charge from that merchant, or bigger than what was paid, is odd too.
  for (const l of moneyIn) {
    const refund = looksLikeRefund(l.merchant);
    if (!refund && !looksLikeMoneyIn(l.merchant) && !l.stated) {
      doubt(l.rowNumber, l.merchant, l.rawAmount, l.rawDate, "unexplained_money_in");
      continue;
    }
    if (refund) {
      const key = merchantKey(l.merchant.replace(REFUND_WORDS, " ").replace(/^[\s:-]+/, ""));
      const paid = charges.filter((c) => c.key === key || c.key.startsWith(key) || key.startsWith(c.key));
      const total = paid.reduce((sum, c) => sum + c.amount, 0);
      if (paid.length === 0) doubt(l.rowNumber, l.merchant, l.rawAmount, l.rawDate, "refund_no_charge");
      else if (Math.abs(l.amount) > total + 0.01) doubt(l.rowNumber, l.merchant, l.rawAmount, l.rawDate, "refund_too_big");
    }
  }
  doubtful.sort((a, b) => a.rowNumber - b.rowNumber);

  // A "Location" column usually holds a city and state ("Los Angeles, CA"); a "Country" column holds a country.
  const isHome = col.country && /location/i.test(col.country) ? isUsLocation : isHomeCountry;
  const amounts = charges.map((c) => c.amount);
  const fileStart = charges[0]?.date ?? 0;
  const results: RowResult[] = charges.map((t, idx) => {
    const hits = txnHits(t, charges.slice(0, idx), amounts, fileStart, isHome);
    const w = watchedMerchants.get(t.key);
    if (w) {
      hits.push({
        id: "watchlist",
        label: "You marked this merchant as fraud before",
        weight: 0.45,
        explanation: `You marked ${w.label} as confirmed fraud on ${watchDate(w)}.`,
      });
    }
    return toResult(hits, {
      subject: { kind: "merchant", key: t.key, label: t.merchant },
      rowNumber: t.rowNumber,
      key: String(t.rowNumber),
      title: t.merchant,
      amount: t.amount,
      date: fmtDate(t.date),
      kind: "transactions",
      adviceFor: (id) => TXN_ADVICE[id],
      safeAdvice: "Nothing unusual found.",
    });
  });

  return {
    kind: "transactions",
    rowsRead: rows.length,
    rowsSkipped: rows.length - charges.length - doubtful.length,
    columns: col,
    results,
    doubtful,
  };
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
  watchlist: "You marked this customer as fraud before. Don't ship until you've confirmed the order another way.",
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

function analyzeOrders(rows: CsvRow[], headers: string[], watched: Watched[] = []): Omit<CsvAnalysis, "summary"> {
  const watchedCustomers = new Map(watched.filter((w) => w.kind === "customer").map((w) => [w.key, w]));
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

  const doubtful: DoubtfulRow[] = [];
  const orders: Order[] = [];
  rows.forEach((r, i) => {
    const rowNumber = i + 1;
    const id = get(r, col.orderId).trim();
    const rawAmount = get(r, col.amount).trim();
    const rawDate = get(r, col.date).trim();
    if (!id && !rawAmount && !get(r, col.customer).trim()) return; // blank row
    const title = `${id || `Row ${rowNumber}`}${get(r, col.customer) ? ` · ${get(r, col.customer).toLowerCase()}` : ""}`;
    const amount = parseAmount(rawAmount);
    const problem = !rawAmount ? "missing_total" : Number.isNaN(amount) ? "bad_total" : amount < 0 ? "negative_total" : amount === 0 ? "zero_total" : null;
    if (problem) {
      doubtful.push({ rowNumber, key: `d${rowNumber}`, title, rawAmount, rawDate, ...DOUBT[problem](rawAmount, rawDate) });
      return;
    }
    orders.push({
      rowNumber,
      id: id || `row ${rowNumber}`,
      date: parseDate(rawDate),
      customer: get(r, col.customer).toLowerCase(),
      amount,
      billing: get(r, col.billingCountry),
      shipping: get(r, col.shippingCountry),
      status: get(r, col.status).toLowerCase(),
      newDevice: isYes(get(r, col.newDevice)),
      newCustomerCol: col.newCustomer ? isYes(get(r, col.newCustomer)) : undefined,
    });
  });

  const typical = median(orders.map((o) => o.amount));
  const byCustomer = new Map<string, Order[]>();
  for (const o of orders) {
    if (!o.customer) continue;
    byCustomer.set(o.customer, [...(byCustomer.get(o.customer) ?? []), o]);
  }
  // Oldest first, so "first order" means the earliest one, whatever order the file is in.
  const when = (o: Order) => (Number.isNaN(o.date) ? Infinity : o.date);
  for (const list of byCustomer.values()) list.sort((a, b) => when(a) - when(b) || a.rowNumber - b.rowNumber);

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

    if (o.billing && o.shipping && normalizeCountry(o.billing) !== normalizeCountry(o.shipping)) {
      hits.push({
        id: "country_mismatch",
        label: "Billing and shipping countries differ",
        weight: 0.3,
        explanation: `Billed in ${o.billing} but shipping to ${o.shipping}.`,
      });
    } else if (o.shipping && !isHomeCountry(o.shipping)) {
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

    const w = o.customer ? watchedCustomers.get(o.customer) : undefined;
    if (w) {
      hits.push({
        id: "watchlist",
        label: "You marked this customer as fraud before",
        weight: 0.45,
        explanation: `You marked ${w.label} as confirmed fraud on ${watchDate(w)}.`,
      });
    }

    return toResult(hits, {
      rowNumber: o.rowNumber,
      key: String(o.rowNumber),
      title: `${o.id}${o.customer ? ` · ${o.customer}` : ""}`,
      subject: o.customer ? { kind: "customer", key: o.customer, label: o.customer } : undefined,
      amount: o.amount,
      date: fmtDate(o.date),
      kind: "orders",
      adviceFor: (id) => ORDER_ADVICE[id],
      safeAdvice: "Okay to fulfil.",
    });
  });

  return {
    kind: "orders",
    rowsRead: rows.length,
    rowsSkipped: rows.length - orders.length - doubtful.length,
    columns: col,
    results,
    doubtful,
  };
}

// ---------- shared ----------

function toResult(
  hits: RowHit[],
  meta: { kind: CsvKind; subject?: RowResult["subject"]; rowNumber: number; key: string; title: string; amount: number; date: string; adviceFor: (id: string) => string | undefined; safeAdvice: string },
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
    action: rowAction(meta.kind, level, reasons[0]?.id),
    subject: meta.subject,
  };
}

/** A review list this app exported (Download CSV) has these columns. It holds results, not raw data. */
export function isRiskRadarExport(headers: string[]): boolean {
  const h = headers.map((x) => x.trim().toLowerCase());
  return ["score", "level", "top_reason", "next_step"].every((c) => h.includes(c));
}

/** `watched`: merchants and customers the user confirmed as fraud before. Rows that match get an extra signal. */
export function analyzeCsv(text: string, kind?: CsvKind, watched: Watched[] = []): CsvAnalysis {
  const { headers, rows } = parseCsv(text);
  if (isRiskRadarExport(headers)) {
    return {
      kind: kind ?? "transactions",
      rowsRead: rows.length,
      rowsSkipped: rows.length,
      columns: {},
      results: [],
      doubtful: [],
      summary: { safe: 0, review: 0, block: 0, doubtful: 0, topReasons: [] },
      notice: "riskradar_export",
    };
  }
  const k = kind ?? guessKind(headers);
  const base = k === "orders" ? analyzeOrders(rows, headers, watched) : analyzeTransactions(rows, headers, watched);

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
      doubtful: base.doubtful.length,
      topReasons: [...reasonCounts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
    },
  };
}

/**
 * Spreadsheet apps run a cell that starts with =, +, -, @, tab or carriage return as a formula.
 * An uploaded file could carry such text in a merchant name, so text cells get a leading
 * apostrophe. Plain numbers (like -12.50) are left alone.
 */
export function safeCell(v: string | number): string {
  const s = String(v);
  if (typeof v === "number" || /^-?\d+(\.\d+)?$/.test(s)) return s;
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** The review queue as a CSV the user can download. Rows that need a manual check come last, with no score. */
export function queueToCsv(results: RowResult[], status: Record<string, string> = {}, doubtful: DoubtfulRow[] = []): string {
  const esc = (v: string | number) => {
    const s = safeCell(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["row", "item", "action", "date", "amount", "score", "level", "top_reason", "next_step", "status"];
  const lines = results.map((r) =>
    [r.rowNumber, r.title, r.action ?? "", r.date, r.amount.toFixed(2), r.score, r.level, r.reasons[0]?.label ?? "", r.advice, status[r.key] ?? "pending"]
      .map(esc)
      .join(","),
  );
  const manual = doubtful.map((d) =>
    [d.rowNumber, d.title, MANUAL_ACTION, d.rawDate, d.rawAmount, "", "manual check", d.issue, d.advice, status[d.key] ?? "pending"].map(esc).join(","),
  );
  return [header.join(","), ...lines, ...manual].join("\n");
}
