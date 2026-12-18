// Small CSV parser (no dependency). Handles quoted fields, commas and
// newlines inside quotes, "" escapes, and \r\n line endings.

export type CsvRow = Record<string, string>;

export function parseCsv(text: string): { headers: string[]; rows: CsvRow[] } {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, ""); // strip Excel's byte-order mark

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map((h) => h.trim());
  const rows = nonEmpty.slice(1).map((r) => {
    const row: CsvRow = {};
    headers.forEach((h, idx) => (row[h] = (r[idx] ?? "").trim()));
    return row;
  });
  return { headers, rows };
}

/**
 * Turn "$1,234.50", "(45.00)", "-45", "45.00-", "$ -45", "USD 45" or "45.00 USD" into a number.
 * Returns NaN if there is no number in it.
 */
export function parseAmount(raw: string | undefined): number {
  if (!raw) return NaN;
  const s = raw.trim();
  const digits = s.replace(/[^\d.]/g, "");
  if (!/\d/.test(digits)) return NaN;
  const firstDigit = s.search(/\d/);
  const lastDigit = s.length - 1 - [...s].reverse().join("").search(/\d/);
  // Minus before the number ("-45", "$ -45"), after it ("45.00-", used by some banks), or brackets "(45.00)".
  const negative =
    /^\(.*\)$/.test(s) || s.slice(0, firstDigit).includes("-") || /^\s*-/.test(s.slice(lastDigit + 1));
  const n = Number(digits);
  if (Number.isNaN(n)) return NaN;
  return negative ? -n : n;
}

/**
 * Some banks mark money in and out with CR (credit) and DR (debit) instead of a sign,
 * either in the amount ("45.00 CR") or in a Type column. Returns undefined when nothing says.
 */
export function amountDirection(raw: string | undefined): "in" | "out" | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (/\b(cr|credit|refund|return|reversal|deposit|payment received)\b/.test(s)) return "in";
  if (/\b(dr|debit|sale|purchase|charge|withdrawal)\b/.test(s)) return "out";
  return undefined;
}

/**
 * Parse a date like 2026-12-01, 12/01/2026, 2026-12-01T10:30 or 12/01/2026 10:30 AM.
 * A date and time with no time zone is read as UTC, so the same file gives the same
 * dates on every computer. Returns NaN if it can't.
 */
export function parseDate(raw: string | undefined): number {
  if (!raw) return NaN;
  const s = raw.trim();
  let date = s;
  let time = "";
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T]+(.*))?$/);
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T]+(.*))?$/);
  if (us) {
    const year = us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    date = `${year}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
    time = us[4] ?? "";
  } else if (iso) {
    date = iso[1];
    time = iso[2] ?? "";
  } else {
    return Date.parse(s);
  }
  if (!time) return Date.parse(`${date}T00:00:00Z`);
  if (/(z|[+-]\d{2}:?\d{2})$/i.test(time)) return Date.parse(`${date}T${time}`);
  const t = time.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!t) return NaN;
  let hour = Number(t[1]);
  if (t[4]) {
    const pm = t[4].toLowerCase() === "pm";
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
  }
  const hh = String(hour).padStart(2, "0");
  return Date.parse(`${date}T${hh}:${t[2]}:${t[3] ?? "00"}Z`);
}
