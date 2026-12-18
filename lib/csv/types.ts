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
}

export interface CsvAnalysis {
  kind: CsvKind;
  rowsRead: number;
  rowsSkipped: number;
  /** Column names we matched, so the user can see how the file was read. */
  columns: Record<string, string | undefined>;
  results: RowResult[]; // every row, highest score first
  summary: {
    safe: number;
    review: number;
    block: number;
    topReasons: { label: string; count: number }[];
  };
  /** Set when the file can't be checked for a known reason, e.g. it is a RiskRadar export. */
  notice?: "riskradar_export";
}
