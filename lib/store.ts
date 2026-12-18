// Saves results in this browser only (localStorage), so the Dashboard can show them.
// Nothing is sent to a server. Message text is never saved, only the score and top reason.

import type { CsvAnalysis, CsvKind, RowResult } from "./csv/types";
import type { RiskLevel } from "./types";

export interface SavedCsv {
  fileName: string;
  savedAt: string; // ISO time
  kind: CsvKind;
  rowsChecked: number;
  summary: CsvAnalysis["summary"];
  queue: RowResult[]; // review + block rows only
  status: Record<string, string>;
}

export interface SavedCheck {
  at: string; // ISO time
  score: number;
  level: RiskLevel;
  topReason: string;
}

const CSV_KEY = "riskradar:last-csv";
const CHECKS_KEY = "riskradar:checks";
const MAX_CHECKS = 50;

const hasStorage = () => typeof window !== "undefined" && !!window.localStorage;

function read<T>(key: string): T | null {
  if (!hasStorage()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the dashboard just won't update.
  }
}

export function toSavedCsv(fileName: string, a: CsvAnalysis, status: Record<string, string>): SavedCsv {
  return {
    fileName,
    savedAt: new Date().toISOString(),
    kind: a.kind,
    rowsChecked: a.results.length,
    summary: a.summary,
    queue: a.results.filter((r) => r.level !== "safe"),
    status,
  };
}

export const saveCsv = (s: SavedCsv) => write(CSV_KEY, s);
export const loadCsv = () => read<SavedCsv>(CSV_KEY);

export function saveCheck(c: SavedCheck) {
  const list = read<SavedCheck[]>(CHECKS_KEY) ?? [];
  write(CHECKS_KEY, [c, ...list].slice(0, MAX_CHECKS));
}
export const loadChecks = () => read<SavedCheck[]>(CHECKS_KEY) ?? [];

export function clearAll() {
  if (!hasStorage()) return;
  window.localStorage.removeItem(CSV_KEY);
  window.localStorage.removeItem(CHECKS_KEY);
}
