import type { RiskLevel } from "../types";

export type CsvKind = "transactions" | "orders";

/** One signal found on one CSV row. */
export interface RowHit {
  id: string;
  label: string;
  weight: number; // 0-1
  /** Plain-language reason, built only from values in the file. */
  explanation: string;
}

export interface RowResult {
  rowNumber: number; // 1 = first data row, matching the line in the spreadsheet minus the header
  key: string; // unique per row, used to track review status
  title: string; // what to show in the queue
  amount: number;
  date: string;
  score: number;
  level: RiskLevel;
  reasons: (RowHit & { points: number })[];
  advice: string;
  /** Short action label, e.g. "Hold order" or "Ask for a refund". Missing in results saved before v3.3. */
  action?: string;
  /** Who the row is about, so the user can ask RiskRadar to remember it after confirming fraud. */
  subject?: { kind: "merchant" | "customer"; key: string; label: string };
}

/**
 * A row RiskRadar could not score with confidence: the amount, date or sign is missing,
 * unreadable or contradictory. These go to a person instead of being skipped or guessed.
 */
export interface DoubtfulRow {
  rowNumber: number;
  key: string; // "d" + row number, used to track review status
  title: string;
  /** The amount and date exactly as written in the file. */
  rawAmount: string;
  rawDate: string;
  issue: string; // short label
  explanation: string; // built only from values in the file
  advice: string;
}

export interface CsvAnalysis {
  kind: CsvKind;
  rowsRead: number;
  rowsSkipped: number;
  /** Column names we matched, so the user can see how the file was read. */
  columns: Record<string, string | undefined>;
  results: RowResult[]; // every row, highest score first
  /** Rows that need a manual check, in file order. They have no score. */
  doubtful: DoubtfulRow[];
  summary: {
    safe: number;
    review: number;
    block: number;
    doubtful: number;
    topReasons: { label: string; count: number }[];
  };
  /** Set when the file can't be checked for a known reason, e.g. it is a RiskRadar export. */
  notice?: "riskradar_export";
}
