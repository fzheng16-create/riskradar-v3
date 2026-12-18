// Turns saved results into the numbers the Dashboard shows. Pure function, easy to test.

import type { SavedCheck, SavedCsv } from "./store";
import type { RiskLevel } from "./types";
import { todoList, type TodoItem } from "./actions";

export interface DashboardStats {
  csv: null | {
    fileName: string;
    savedAt: string;
    kind: SavedCsv["kind"];
    rowsChecked: number;
    levels: Record<RiskLevel, number>;
    /** Why rows were flagged: each reason counted once per flagged row. */
    reasons: { label: string; count: number }[];
    pending: number;
    confirmed: number;
    fine: number;
    nextUp: SavedCsv["queue"]; // highest-score pending items, max 5
    /** Rows that need a manual check, and how many of them are still pending. */
    doubtful: number;
    doubtfulPending: number;
    /** Pending work grouped by action, e.g. "Hold order: 2", most urgent first. */
    todo: TodoItem[];
  };
  checks: {
    total: number;
    levels: Record<RiskLevel, number>;
    recent: SavedCheck[];
  };
}

export function computeDashboard(csv: SavedCsv | null, checks: SavedCheck[]): DashboardStats {
  const checkLevels = { safe: 0, review: 0, block: 0 };
  for (const c of checks) checkLevels[c.level]++;

  let csvStats: DashboardStats["csv"] = null;
  if (csv) {
    const st = (key: string) => csv.status[key] ?? "pending";
    const counts = new Map<string, number>();
    for (const r of csv.queue) {
      for (const label of new Set(r.reasons.map((x) => x.label))) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const pendingRows = csv.queue.filter((r) => st(r.key) === "pending");
    csvStats = {
      fileName: csv.fileName,
      savedAt: csv.savedAt,
      kind: csv.kind,
      rowsChecked: csv.rowsChecked,
      levels: { safe: csv.summary.safe, review: csv.summary.review, block: csv.summary.block },
      reasons: [...counts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        .slice(0, 6),
      pending: pendingRows.length,
      confirmed: csv.queue.filter((r) => st(r.key) === "confirmed fraud").length,
      fine: csv.queue.filter((r) => st(r.key) === "looks fine").length,
      nextUp: [...pendingRows].sort((a, b) => b.score - a.score).slice(0, 5),
      doubtful: (csv.doubtful ?? []).length,
      doubtfulPending: (csv.doubtful ?? []).filter((d) => st(d.key) === "pending").length,
      todo: todoList(csv.kind, pendingRows, (csv.doubtful ?? []).filter((d) => st(d.key) === "pending").length),
    };
  }

  return { csv: csvStats, checks: { total: checks.length, levels: checkLevels, recent: checks.slice(0, 5) } };
}
