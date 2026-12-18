// Browser-only helpers for the two downloads. jsPDF is loaded on first use.

import type { SavedCsv } from "../store";
import { queueToCsv } from "../csv/analyze";
import { buildReportPdf } from "./pdf";

export async function downloadPdf(saved: SavedCsv) {
  const { jsPDF } = await import("jspdf");
  buildReportPdf(jsPDF, saved).save("riskradar-report.pdf");
}

export function downloadCsv(saved: SavedCsv) {
  const blob = new Blob([queueToCsv(saved.queue, saved.status)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "riskradar-review-queue.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
