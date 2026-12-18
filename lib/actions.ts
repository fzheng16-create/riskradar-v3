// Turns scores into plain decisions: what's the verdict, and what exactly should you do.
// The score stays as a reference. These labels are fixed text tied to each rule, never invented.

import type { CsvKind, RowResult } from "./csv/types";
import type { RiskLevel } from "./types";

/** The one-line verdict shown at the top of a message check. */
export const VERDICT: Record<RiskLevel, { title: string; detail: string }> = {
  block: { title: "Stop. Don't pay, click or reply.", detail: "This looks like a scam." },
  review: { title: "Pause. Check before you act.", detail: "Some signs need checking before you do what it asks." },
  safe: { title: "No warning signs found.", detail: "Only act on it if you were expecting it." },
};

/** Short action for a card transaction, by its top reason. */
const TXN_ACTION: Record<string, string> = {
  duplicate_charge: "Ask for a refund",
  small_test_charge: "Call your bank",
  merchant_spike: "Check your receipt",
  overall_spike: "Confirm it was you",
  price_hike: "Check the price change",
  subscription_new: "Cancel if unwanted",
  new_merchant: "Confirm it was you",
  foreign: "Confirm it was you",
  watchlist: "Dispute this charge",
};

/** Short action for a store order, by its top reason. */
const ORDER_ACTION: Record<string, string> = {
  chargeback_history: "Contact customer first",
  refund_history: "Ship with signature",
  velocity: "Hold and verify",
  country_mismatch: "Verify address",
  cross_border: "Verify address",
  high_amount: "Verify customer",
  new_customer_high: "Verify customer",
  disposable_email: "Verify customer",
  new_device: "Verify customer",
  watchlist: "Hold order",
};

/** The action label for one scored row. */
export function rowAction(kind: CsvKind, level: RiskLevel, topReasonId?: string): string {
  if (level === "safe") return kind === "orders" ? "Okay to ship" : "No action";
  if (kind === "orders") {
    if (level === "block") return "Don't ship yet";
    return (topReasonId && ORDER_ACTION[topReasonId]) || "Verify customer";
  }
  return (topReasonId && TXN_ACTION[topReasonId]) || "Confirm it was you";
}

/** Works for rows saved by older versions too, which have no action stored. */
export function actionOf(kind: CsvKind, r: Pick<RowResult, "level" | "reasons"> & { action?: string }): string {
  return r.action || rowAction(kind, r.level, r.reasons[0]?.id);
}

export const MANUAL_ACTION = "Check by hand";

export interface TodoItem {
  action: string;
  count: number;
  level: RiskLevel | "manual";
}

/** Groups pending rows by action, most urgent first: block actions, then review, then manual checks. */
export function todoList(
  kind: CsvKind,
  pendingRows: (Pick<RowResult, "level" | "reasons"> & { action?: string })[],
  pendingManual: number,
): TodoItem[] {
  const map = new Map<string, TodoItem>();
  for (const r of pendingRows) {
    if (r.level === "safe") continue;
    const action = actionOf(kind, r);
    const item = map.get(action) ?? { action, count: 0, level: r.level };
    item.count++;
    if (r.level === "block") item.level = "block";
    map.set(action, item);
  }
  const rank = { block: 0, review: 1, manual: 2 } as const;
  const items = [...map.values()].sort(
    (a, b) => rank[a.level as keyof typeof rank] - rank[b.level as keyof typeof rank] || b.count - a.count || a.action.localeCompare(b.action),
  );
  if (pendingManual > 0) items.push({ action: MANUAL_ACTION, count: pendingManual, level: "manual" });
  return items;
}
