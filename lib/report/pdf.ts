// Builds the PDF report with jsPDF. Text only: summary, top reasons, and the review list.
// The jsPDF class is passed in so the page can load it only when the button is pressed.

import type { jsPDF as JsPDF, jsPDFOptions } from "jspdf";
import { computeDashboard } from "../dashboard";
import type { SavedCsv } from "../store";
import { actionOf, MANUAL_ACTION } from "../actions";

type JsPDFCtor = new (opts?: jsPDFOptions) => JsPDF;

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const MARGIN = 48;
const PAGE_H = 792; // US Letter in points
const PAGE_W = 612;
const WIDTH = PAGE_W - MARGIN * 2;

export function buildReportPdf(JsPDFClass: JsPDFCtor, saved: SavedCsv, now = new Date()): JsPDF {
  const doc = new JsPDFClass({ unit: "pt", format: "letter" });
  const stats = computeDashboard(saved, []).csv!;
  let y = MARGIN;

  const need = (h: number) => {
    if (y + h > PAGE_H - MARGIN) {
      doc.addPage();
      y = MARGIN;
    }
  };
  const text = (s: string, size = 10, bold = false, color: [number, number, number] = [30, 41, 59]) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(s, WIDTH) as string[];
    const lh = size * 1.35;
    need(lines.length * lh);
    doc.text(lines, MARGIN, y + size);
    y += lines.length * lh;
  };
  const gap = (h = 10) => (y += h);
  const muted: [number, number, number] = [100, 116, 139];

  text("RiskRadar report", 20, true);
  gap(2);
  text(`File: ${saved.fileName} (${saved.kind === "orders" ? "store orders" : "card transactions"})`, 10, false, muted);
  text(`Created: ${now.toISOString().slice(0, 16).replace("T", " ")} UTC`, 10, false, muted);
  gap(12);

  text("Summary", 13, true);
  gap(2);
  text(
    `Checked ${stats.rowsChecked} rows: ${stats.levels.block} block, ${stats.levels.review} review, ${stats.levels.safe} safe. ` +
      `${stats.pending} still pending, ${stats.confirmed} confirmed fraud, ${stats.fine} marked as fine.` +
      (stats.doubtful > 0 ? ` ${stats.doubtful} ${stats.doubtful === 1 ? "row needs" : "rows need"} a manual check.` : ""),
  );
  gap(12);

  text("To-do list", 13, true);
  gap(2);
  if (stats.todo.length === 0) text("Nothing left to do. Every flagged row has a status.");
  for (const t of stats.todo) text(`- ${t.action}: ${t.count} ${t.count === 1 ? "row" : "rows"}`);
  gap(12);

  if (stats.reasons.length > 0) {
    text("Top reasons", 13, true);
    gap(2);
    for (const r of stats.reasons) text(`- ${r.label}: ${r.count} ${r.count === 1 ? "row" : "rows"}`);
    gap(12);
  }

  text("Rows to act on", 13, true);
  gap(4);
  if (saved.queue.length === 0) text("Nothing needs review.");
  for (const r of saved.queue) {
    const status = saved.status[r.key] ?? "pending";
    need(60);
    text(`${actionOf(saved.kind, r).toUpperCase()}: ${r.title}`, 11, true);
    text(`What to do: ${r.advice}`, 9);
    for (const reason of r.reasons) text(`Why: ${reason.label}. ${reason.explanation}`, 9);
    text(`Row ${r.rowNumber} · ${r.date} · ${USD.format(r.amount)} · Score ${r.score} (${r.level}) · Status: ${status}`, 9, false, muted);
    gap(10);
  }

  const doubtful = saved.doubtful ?? [];
  if (doubtful.length > 0) {
    gap(4);
    text("Needs a manual check", 13, true);
    gap(2);
    text("RiskRadar couldn't score these rows with confidence, so a person should look at them.", 9, false, muted);
    gap(4);
    for (const d of doubtful) {
      need(48);
      text(`${MANUAL_ACTION.toUpperCase()}: ${d.title}`, 11, true);
      text(`What to do: ${d.advice}`, 9);
      text(`Why: ${d.issue}. ${d.explanation}`, 9);
      text(`Row ${d.rowNumber} · ${d.rawDate || "no date"} · ${d.rawAmount || "no amount"} · Status: ${saved.status[d.key] ?? "pending"}`, 9, false, muted);
      gap(10);
    }
  }

  gap(6);
  text(
    "RiskRadar gives a second opinion, not a guarantee. Scores come from fixed, documented rules applied to this file only. " +
      "Demo data is synthetic.",
    8,
    false,
    muted,
  );
  return doc;
}
