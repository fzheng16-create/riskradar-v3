// Browser-only helpers for the two downloads. jsPDF is loaded on first use.

import type { SavedCsv } from "../store";
import { queueToCsv } from "../csv/analyze";
import { buildReportPdf } from "./pdf";

export async function downloadPdf(saved: SavedCsv) {
  const { jsPDF } = await import("jspdf");
  buildReportPdf(jsPDF, saved).save("riskradar-report.pdf");
}

export function downloadCsv(saved: SavedCsv) {
  const blob = new Blob([queueToCsv(saved.queue, saved.status, saved.doubtful ?? [])], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "riskradar-review-queue.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

export function downloadFeedbackLog(text: string) {
  const blob = new Blob([text], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "riskradar-feedback-log.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
