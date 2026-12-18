"use client";

// Check a CSV: a card/bank statement (people, freelancers) or a store's order export (sellers).
// The file is read and checked in the browser. Nothing is uploaded.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { analyzeCsv } from "@/lib/csv/analyze";
import { downloadCsv, downloadPdf } from "@/lib/report/download";
import { addWatched, loadWatched, removeWatched, saveCsv, toSavedCsv } from "@/lib/store";
import type { Watched } from "@/lib/feedback";
import type { CsvAnalysis, CsvKind, RowResult } from "@/lib/csv/types";
import type { RiskLevel } from "@/lib/types";
import { actionOf, MANUAL_ACTION, todoList } from "@/lib/actions";

const ACTION_BADGE: Record<RiskLevel | "manual", string> = {
  block: "bg-rose-600 text-white",
  review: "bg-amber-400 text-amber-950",
  safe: "bg-emerald-100 text-emerald-800",
  manual: "bg-amber-200 text-amber-900",
};
/** Plain names for the three levels, so the tiles say what to do, not just a category. */
const TILE: Record<RiskLevel, string> = { block: "Act now", review: "Check first", safe: "No action needed" };
const STATUSES = ["pending", "looks fine", "confirmed fraud"] as const;
const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const SAMPLES: { label: string; file: string }[] = [
  { label: "Sample card statement", file: "/samples/card-transactions.csv" },
  { label: "Sample store orders", file: "/samples/store-orders.csv" },
];

export default function CsvPage() {
  const [csvText, setCsvText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [kind, setKind] = useState<"auto" | CsvKind>("auto");
  const [showAll, setShowAll] = useState(false);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Merchants and customers you confirmed as fraud before. Matching rows get flagged in every file.
  const [watched, setWatched] = useState<Watched[]>([]);
  useEffect(() => setWatched(loadWatched()), []);

  const analysis: CsvAnalysis | null = useMemo(() => {
    if (!csvText) return null;
    return analyzeCsv(csvText, kind === "auto" ? undefined : kind, watched);
  }, [csvText, kind, watched]);
  const isWatched = (s: RowResult["subject"]) => !!s && watched.some((w) => w.kind === s.kind && w.key === s.key);

  const queue = analysis ? analysis.results.filter((r) => r.level !== "safe") : [];
  const shown = analysis ? (showAll ? analysis.results : queue) : [];
  const pendingRows = queue.filter((r) => (status[r.key] ?? "pending") === "pending");
  const pending = pendingRows.length;
  const pendingManual = analysis ? analysis.doubtful.filter((d) => (status[d.key] ?? "pending") === "pending").length : 0;
  const todo = analysis ? todoList(analysis.kind, pendingRows, pendingManual) : [];
  const saved =
    analysis && analysis.results.length + analysis.doubtful.length > 0 ? toSavedCsv(fileName, analysis, status) : null;

  // Keep the latest result in this browser so the Dashboard can show it.
  useEffect(() => {
    if (saved) saveCsv(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, status]);

  function load(text: string, name: string) {
    setError(null);
    setStatus({});
    setOpen(null);
    setCsvText(text);
    setFileName(name);
  }

  async function loadSample(file: string, label: string) {
    try {
      const res = await fetch(file);
      if (!res.ok) throw new Error();
      load(await res.text(), label);
    } catch {
      setError("Couldn't load the sample file. Check your connection and try again.");
    }
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      setError("Please use a file under 5 MB.");
      return;
    }
    f.text()
      .then((t) => load(t, f.name))
      .catch(() => setError("Couldn't read that file. Save it as a CSV and try again."));
  }

  function changeKind(k: typeof kind) {
    // Rows are numbered differently for each file type, so start the review over.
    setStatus({});
    setOpen(null);
    setKind(k);
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Check a CSV</h1>
      <p className="mt-1 text-slate-600">
        Upload a card statement or your store&apos;s order export. RiskRadar flags odd charges or risky orders and builds a
        list to review. Your file stays in your browser.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
          Choose CSV file
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = ""; // so choosing the same file again still works
            }}
          />
        </label>
        {SAMPLES.map((s) => (
          <button
            key={s.file}
            onClick={() => loadSample(s.file, s.label)}
            className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-100"
          >
            {s.label}
          </button>
        ))}
        <select
          value={kind}
          onChange={(e) => changeKind(e.target.value as typeof kind)}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
          aria-label="File type"
        >
          <option value="auto">Detect file type</option>
          <option value="transactions">Card or bank statement</option>
          <option value="orders">Store orders</option>
        </select>
      </div>

      {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}

      {analysis && (
        <>
          {analysis.notice !== "riskradar_export" && (
            <p className="mt-4 text-xs text-slate-500">
              {fileName}: checked {analysis.results.length} of {analysis.rowsRead} rows as{" "}
              {analysis.kind === "orders" ? "store orders" : "card transactions"}.
              {analysis.rowsSkipped > 0 &&
                ` Left out ${analysis.rowsSkipped}: ${analysis.kind === "orders" ? "blank rows" : "money in (refunds, deposits, payments) and blank rows"}.`}
              {analysis.doubtful.length > 0 &&
                ` ${analysis.doubtful.length} ${analysis.doubtful.length === 1 ? "row needs" : "rows need"} a manual check.`}
            </p>
          )}

          <div className={`mt-3 grid gap-3 text-center ${analysis.doubtful.length > 0 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
            {(["block", "review", "safe"] as const).map((l) => (
              <div key={l} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-2xl font-bold">{analysis.summary[l]}</p>
                <p className="text-xs text-slate-500">{TILE[l]}</p>
              </div>
            ))}
            {analysis.doubtful.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-2xl font-bold text-amber-900">{analysis.doubtful.length}</p>
                <p className="text-xs text-amber-800">Check by hand</p>
              </div>
            )}
          </div>

          {saved && (
            <p className="mt-3 text-xs text-slate-500">
              Saved in this browser for the{" "}
              <Link href="/dashboard" className="text-indigo-600 hover:underline">
                Dashboard
              </Link>
              .
            </p>
          )}

          {analysis.notice === "riskradar_export" && (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              This is a review list downloaded from RiskRadar, so it holds results, not transactions. Please upload the
              original statement or order export instead.
            </p>
          )}

          {analysis.results.length === 0 && analysis.doubtful.length === 0 && analysis.notice !== "riskradar_export" && (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              No usable rows found. Check that the file has a header row with columns like Date, Description and Amount
              (statements) or Order ID, Customer Email and Total (orders).
            </p>
          )}

          {(queue.length > 0 || analysis.doubtful.length > 0) && (
            <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4" data-testid="todo">
              <h2 className="font-semibold">Your to-do list</h2>
              {todo.length === 0 ? (
                <p className="mt-1 text-sm text-slate-600">All done. Every flagged row has a status.</p>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {todo.map((t) => (
                    <li key={t.action} className={`rounded-full px-3 py-1 font-medium ${ACTION_BADGE[t.level]}`}>
                      {t.action}: {t.count}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Do these first, then mark each row below as &quot;looks fine&quot; or &quot;confirmed fraud&quot;.
              </p>
            </section>
          )}

          <div className="mt-6 flex items-center justify-between">
            <h2 className="font-semibold">
              Rows to act on <span className="font-normal text-slate-500">({pending} pending of {queue.length})</span>
            </h2>
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Show safe rows too
              </label>
              <button
                onClick={() => saved && downloadCsv(saved)}
                disabled={!saved || queue.length + analysis.doubtful.length === 0}
                className="rounded border border-slate-300 bg-white px-3 py-1 hover:bg-slate-100 disabled:opacity-50"
              >
                Download CSV
              </button>
              <button
                onClick={() => saved && downloadPdf(saved)}
                disabled={!saved}
                className="rounded border border-slate-300 bg-white px-3 py-1 hover:bg-slate-100 disabled:opacity-50"
              >
                Download PDF
              </button>
            </div>
          </div>

          <ul className="mt-3 space-y-2">
            {shown.map((r: RowResult) => (
              <li key={`${r.key}-${r.rowNumber}`} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ACTION_BADGE[r.level]}`} data-testid="action">
                    {actionOf(analysis.kind, r)}
                  </span>
                  <button className="flex-1 text-left text-sm font-medium" onClick={() => setOpen(open === r.key ? null : r.key)}>
                    {r.title}
                    <span className="ml-2 font-normal text-slate-500">
                      {r.date} · {USD.format(r.amount)}
                    </span>
                  </button>
                  {r.level !== "safe" && (
                    <select
                      value={status[r.key] ?? "pending"}
                      onChange={(e) => setStatus({ ...status, [r.key]: e.target.value })}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                      aria-label="Review status"
                    >
                      {STATUSES.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  )}
                </div>
                {r.reasons.length > 0 && (
                  <p className="mt-2 text-sm text-slate-700">
                    <span className="font-medium">{r.reasons[0].label}.</span> {r.reasons[0].explanation}
                  </p>
                )}
                {status[r.key] === "confirmed fraud" && r.subject && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {isWatched(r.subject) ? (
                      <>
                        <span className="text-slate-600">
                          Remembered. Future files will flag this {r.subject.kind}.
                        </span>
                        <button
                          onClick={() => r.subject && setWatched(removeWatched(r.subject.kind, r.subject.key))}
                          className="text-slate-500 underline hover:text-slate-700"
                        >
                          Forget
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => r.subject && setWatched(addWatched(r.subject))}
                        className="rounded border border-indigo-300 bg-indigo-50 px-2 py-1 font-medium text-indigo-700 hover:bg-indigo-100"
                      >
                        Remember this {r.subject.kind} for next time
                      </button>
                    )}
                  </div>
                )}
                {open === r.key && r.reasons.length > 1 && (
                  <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
                    {r.reasons.slice(1).map((x) => (
                      <li key={x.id}>
                        {x.label} (+{x.points}): {x.explanation}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-sm text-slate-800">
                  <span className="font-medium">What to do:</span> {r.advice}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Score {r.score} / 100{r.reasons.length > 1 ? " · tap the row for all reasons" : ""}
                </p>
              </li>
            ))}
          </ul>

          {analysis.doubtful.length > 0 && (
            <section className="mt-8">
              <h2 className="font-semibold">
                Needs a manual check{" "}
                <span className="font-normal text-slate-500">
                  ({analysis.doubtful.filter((d) => (status[d.key] ?? "pending") === "pending").length} pending of{" "}
                  {analysis.doubtful.length})
                </span>
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                RiskRadar couldn&apos;t score these rows with confidence: the amount, date or plus/minus sign is missing,
                unreadable or doesn&apos;t fit the rest of the file. Nothing was guessed. Please look at each one yourself.
              </p>
              <ul className="mt-3 space-y-2">
                {analysis.doubtful.map((d) => (
                  <li key={d.key} className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ACTION_BADGE.manual}`}>{MANUAL_ACTION}</span>
                      <span className="flex-1 text-sm font-medium">
                        {d.title}
                        <span className="ml-2 font-normal text-slate-600">
                          Row {d.rowNumber} · {d.rawDate || "no date"} · {d.rawAmount || "no amount"}
                        </span>
                      </span>
                      <select
                        value={status[d.key] ?? "pending"}
                        onChange={(e) => setStatus({ ...status, [d.key]: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        aria-label="Manual check status"
                      >
                        {STATUSES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <p className="mt-2 text-sm text-slate-800">
                      <span className="font-medium">{d.issue}.</span> {d.explanation}
                    </p>
                    <p className="mt-2 text-sm text-slate-800">
                      <span className="font-medium">What to do:</span> {d.advice}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
