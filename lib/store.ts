// Saves results in this browser only (localStorage), so the Dashboard can show them.
// Nothing is sent to a server. Message text is never saved, only the score and top reason.

import type { CsvAnalysis, CsvKind, DoubtfulRow, RowResult } from "./csv/types";
import type { RiskLevel } from "./types";
import { CHECK_ANSWERS, MAX_WATCHED, mergeKeywords, type CheckAnswer, type MyKeyword, type Watched } from "./feedback";

export interface SavedCsv {
  fileName: string;
  savedAt: string; // ISO time
  kind: CsvKind;
  rowsChecked: number;
  summary: CsvAnalysis["summary"];
  queue: RowResult[]; // review + block rows only
  /** Rows that need a manual check. Missing in results saved before v3.2. */
  doubtful?: DoubtfulRow[];
  status: Record<string, string>;
}

export interface SavedCheck {
  at: string; // ISO time
  score: number;
  level: RiskLevel;
  topReason: string;
  /** The user's follow-up answer: was it really a scam? */
  answer?: CheckAnswer;
  answeredAt?: string;
}

const CSV_KEY = "riskradar:last-csv";
const CHECKS_KEY = "riskradar:checks";
const KEYWORDS_KEY = "riskradar:my-keywords";
const WATCHED_KEY = "riskradar:watched";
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
    doubtful: a.doubtful,
    status,
  };
}

// Saved data can be old, edited by hand or cut short, so check its shape before the Dashboard uses it.
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const LEVELS = ["safe", "review", "block"];

function isRow(v: unknown): v is RowResult {
  return isObj(v) && typeof v.rowNumber === "number" && typeof v.key === "string" && typeof v.score === "number" &&
    LEVELS.includes(v.level as string) && Array.isArray(v.reasons);
}

function isDoubtful(v: unknown): v is DoubtfulRow {
  return isObj(v) && typeof v.rowNumber === "number" && typeof v.key === "string" && typeof v.issue === "string" &&
    typeof v.title === "string" && typeof v.advice === "string";
}

export function isSavedCsv(v: unknown): v is SavedCsv {
  return isObj(v) && typeof v.fileName === "string" && typeof v.savedAt === "string" &&
    typeof v.rowsChecked === "number" && isObj(v.summary) &&
    ["safe", "review", "block"].every((k) => typeof (v.summary as Record<string, unknown>)[k] === "number") &&
    Array.isArray((v.summary as Record<string, unknown>).topReasons) &&
    Array.isArray(v.queue) && v.queue.every(isRow) && isObj(v.status) &&
    (v.doubtful === undefined || (Array.isArray(v.doubtful) && v.doubtful.every(isDoubtful)));
}

export function isSavedCheck(v: unknown): v is SavedCheck {
  return isObj(v) && typeof v.at === "string" && typeof v.score === "number" &&
    LEVELS.includes(v.level as string) && typeof v.topReason === "string" &&
    (v.answer === undefined || CHECK_ANSWERS.includes(v.answer as CheckAnswer));
}

export function isKeyword(v: unknown): v is MyKeyword {
  return isObj(v) && typeof v.term === "string" && typeof v.addedAt === "string";
}

export function isWatched(v: unknown): v is Watched {
  return isObj(v) && (v.kind === "merchant" || v.kind === "customer") && typeof v.key === "string" &&
    typeof v.label === "string" && typeof v.addedAt === "string";
}

export const saveCsv = (s: SavedCsv) => write(CSV_KEY, s);
export function loadCsv(): SavedCsv | null {
  const v = read<unknown>(CSV_KEY);
  return isSavedCsv(v) ? v : null;
}

export function loadChecks(): SavedCheck[] {
  const v = read<unknown>(CHECKS_KEY);
  return Array.isArray(v) ? v.filter(isSavedCheck) : [];
}

export function saveCheck(c: SavedCheck) {
  write(CHECKS_KEY, [c, ...loadChecks()].slice(0, MAX_CHECKS));
}

/** Record the user's follow-up answer on one saved check. */
export function answerCheck(at: string, answer: CheckAnswer) {
  write(CHECKS_KEY, loadChecks().map((c) => (c.at === at ? { ...c, answer, answeredAt: new Date().toISOString() } : c)));
}

export function loadKeywords(): MyKeyword[] {
  const v = read<unknown>(KEYWORDS_KEY);
  return Array.isArray(v) ? v.filter(isKeyword) : [];
}

export function addKeywords(terms: string[]): MyKeyword[] {
  const next = mergeKeywords(loadKeywords(), terms, new Date().toISOString());
  write(KEYWORDS_KEY, next);
  return next;
}

export function removeKeyword(term: string): MyKeyword[] {
  const next = loadKeywords().filter((k) => k.term !== term);
  write(KEYWORDS_KEY, next);
  return next;
}

export function loadWatched(): Watched[] {
  const v = read<unknown>(WATCHED_KEY);
  return Array.isArray(v) ? v.filter(isWatched) : [];
}

export function addWatched(w: Omit<Watched, "addedAt">): Watched[] {
  const rest = loadWatched().filter((x) => !(x.kind === w.kind && x.key === w.key));
  const next = [{ ...w, addedAt: new Date().toISOString() }, ...rest].slice(0, MAX_WATCHED);
  write(WATCHED_KEY, next);
  return next;
}

export function removeWatched(kind: Watched["kind"], key: string): Watched[] {
  const next = loadWatched().filter((x) => !(x.kind === kind && x.key === key));
  write(WATCHED_KEY, next);
  return next;
}

/** Removes the keywords and the remembered merchants and customers. */
export function clearLearned() {
  if (!hasStorage()) return;
  window.localStorage.removeItem(KEYWORDS_KEY);
  window.localStorage.removeItem(WATCHED_KEY);
}

export function clearAll() {
  if (!hasStorage()) return;
  window.localStorage.removeItem(CSV_KEY);
  window.localStorage.removeItem(CHECKS_KEY);
}
