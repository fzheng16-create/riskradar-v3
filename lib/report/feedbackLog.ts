// The feedback log: every check the user followed up on, so they can see later how often RiskRadar was right.
// Holds no message text, only what the Dashboard already shows.

import { safeCell } from "../csv/analyze";
import type { SavedCheck, SavedCsv } from "../store";

const esc = (v: string | number) => {
  const s = safeCell(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const ANSWER: Record<string, string> = { scam: "was a scam", fine: "was fine", unsure: "not sure" };

/** One line per message check and per flagged CSV row, with what RiskRadar said and what the user found. */
export function feedbackLogCsv(checks: SavedCheck[], csv: SavedCsv | null): string {
  const header = ["source", "item", "checked_at", "riskradar_said", "score", "top_reason", "you_found", "answered_at", "right"];
  const lines: string[] = [];
  for (const c of checks) {
    const flagged = c.level !== "safe";
    const right =
      c.answer === "scam" ? (flagged ? "yes" : "no (missed)") : c.answer === "fine" ? (flagged ? "no (false alarm)" : "yes") : "";
    lines.push(
      ["message", "message check", c.at, c.level, c.score, c.topReason, c.answer ? ANSWER[c.answer] : "no answer yet", c.answeredAt ?? "", right]
        .map(esc)
        .join(","),
    );
  }
  if (csv) {
    for (const r of csv.queue) {
      const s = csv.status[r.key] ?? "pending";
      const right = s === "confirmed fraud" ? "yes" : s === "looks fine" ? "no (false alarm)" : "";
      lines.push(
        [`csv: ${csv.fileName}`, r.title, csv.savedAt, r.level, r.score, r.reasons[0]?.label ?? "", s, "", right].map(esc).join(","),
      );
    }
  }
  return [header.join(","), ...lines].join("\n");
}
