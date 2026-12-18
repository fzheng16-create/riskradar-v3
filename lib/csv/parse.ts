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

/** Turn "$1,234.50", "(45.00)" or "-45" into a number. Returns NaN if it isn't one. */
export function parseAmount(raw: string | undefined): number {
  if (!raw) return NaN;
  const s = raw.trim();
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  const n = Number(s.replace(/[()$,\s-]/g, ""));
  return negative ? -n : n;
}

/** Parse a date like 2026-12-01, 12/01/2026 or 2026-12-01T10:30. Returns NaN if it can't. */
export function parseDate(raw: string | undefined): number {
  if (!raw) return NaN;
  const s = raw.trim();
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(.*)$/);
  if (us) {
    const year = us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    return Date.parse(`${year}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}${us[4] ? "T" + us[4].trim() : ""}`);
  }
  return Date.parse(s);
}
