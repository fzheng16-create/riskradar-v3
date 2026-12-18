"use client";

// Dashboard: a summary of the latest CSV check and recent message checks.
// Reads only what was saved in this browser. Nothing comes from a server.

import { useEffect, useState } from "react";
import Link from "next/link";
import { analyzeCsv } from "@/lib/csv/analyze";
import { computeDashboard, type DashboardStats } from "@/lib/dashboard";
import { downloadCsv, downloadPdf } from "@/lib/report/download";
import { clearAll, loadChecks, loadCsv, saveCsv, toSavedCsv, type SavedCsv } from "@/lib/store";
import type { RiskLevel } from "@/lib/types";

const LEVELS: RiskLevel[] = ["block", "review", "safe"];
const LEVEL_BAR: Record<RiskLevel, string> = { block: "bg-rose-500", review: "bg-amber-400", safe: "bg-emerald-500" };
const LEVEL_DOT: Record<RiskLevel, string> = { block: "bg-rose-500", review: "bg-amber-400", safe: "bg-emerald-500" };
const LEVEL_LABEL: Record<RiskLevel, string> = { block: "Block", review: "Review", safe: "Safe" };
const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const SAMPLES = [
  { label: "Sample card statement", file: "/samples/card-transactions.csv" },
  { label: "Sample store orders", file: "/samples/store-orders.csv" },
];

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** One stacked bar for safe / review / block, with a legend that carries the numbers. */
function LevelBar({ levels }: { levels: Record<RiskLevel, number> }) {
  const total = LEVELS.reduce((n, l) => n + levels[l], 0);
  if (total === 0) return <p className="text-sm text-slate-500">Nothing checked yet.</p>;
  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100" role="img"
        aria-label={LEVELS.map((l) => `${LEVEL_LABEL[l]} ${levels[l]}`).join(", ")}>
        {LEVELS.filter((l) => levels[l] > 0).map((l) => (
          <div key={l} className={LEVEL_BAR[l]} style={{ width: `${(levels[l] / total) * 100}%` }}
            title={`${LEVEL_LABEL[l]}: ${levels[l]} of ${total}`} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-4 text-sm text-slate-700">
        {LEVELS.map((l) => (
          <li key={l} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${LEVEL_DOT[l]}`} />
            {LEVEL_LABEL[l]} <span className="font-semibold">{levels[l]}</span>
            <span className="text-slate-400">({Math.round((levels[l] / total) * 100)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars, one per reason, value written at the end. */
function ReasonBars({ reasons }: { reasons: { label: string; count: number }[] }) {
  if (reasons.length === 0) return <p className="text-sm text-slate-500">No rows were flagged.</p>;
  const max = Math.max(...reasons.map((r) => r.count));
  return (
    <ul className="space-y-2">
      {reasons.map((r) => (
        <li key={r.label} className="text-sm" title={`${r.label}: ${r.count} flagged ${r.count === 1 ? "row" : "rows"}`}>
          <div className="flex justify-between text-slate-700">
            <span>{r.label}</span>
            <span className="font-semibold">{r.count}</span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100">
            <div className="h-1.5 rounded-full bg-indigo-500" style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function DashboardPage() {
  const [saved, setSaved] = useState<SavedCsv | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);

  function refresh() {
    const csv = loadCsv();
    setSaved(csv);
    setStats(computeDashboard(csv, loadChecks()));
  }
  useEffect(refresh, []);

  async function trySample(file: string, label: string) {
    const text = await (await fetch(file)).text();
    saveCsv(toSavedCsv(label, analyzeCsv(text), {}));
    refresh();
  }

  function clear() {
    clearAll();
    refresh();
  }

  if (!stats) return null; // first render, before reading this browser's storage

  const csv = stats.csv;
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="mt-1 text-slate-600">Your latest file check and recent message checks, saved only in this browser.</p>
        </div>
        {saved && (
          <div className="flex gap-2 text-xs">
            <button onClick={() => downloadPdf(saved)} className="rounded bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700">
              Download PDF report
            </button>
            <button onClick={() => downloadCsv(saved)} className="rounded border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-100">
              Download CSV
            </button>
          </div>
        )}
      </div>

      {!csv && (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
          <p>
            No file checked yet. Go to{" "}
            <Link href="/merchant" className="text-indigo-600 hover:underline">Check a CSV</Link>, or try a sample here:
          </p>
          <div className="mt-3 flex gap-2">
            {SAMPLES.map((s) => (
              <button key={s.file} onClick={() => trySample(s.file, s.label)}
                className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-100">
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {csv && (
        <>
          <p className="mt-4 text-xs text-slate-500">
            From {csv.fileName} ({csv.kind === "orders" ? "store orders" : "card transactions"}), checked{" "}
            {new Date(csv.savedAt).toLocaleString()}.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            {[
              { n: csv.rowsChecked, label: "Rows checked" },
              { n: csv.pending, label: "Waiting for review" },
              { n: csv.confirmed, label: "Confirmed fraud" },
              { n: csv.fine, label: "Marked as fine" },
            ].map((t) => (
              <div key={t.label} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-2xl font-bold">{t.n}</p>
                <p className="text-xs text-slate-500">{t.label}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Card title="Risk distribution">
              <LevelBar levels={csv.levels} />
            </Card>
            <Card title="Top reasons (flagged rows)">
              <ReasonBars reasons={csv.reasons} />
            </Card>
          </div>

          <div className="mt-4">
            <Card title={`Next to review (${csv.pending} pending)`}>
              {csv.nextUp.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing pending. Nice work.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {csv.nextUp.map((r) => (
                    <li key={r.key} className="flex items-center gap-3 py-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${LEVEL_DOT[r.level]}`} title={LEVEL_LABEL[r.level]} />
                      <span className="w-8 font-semibold">{r.score}</span>
                      <span className="flex-1">
                        {r.title} <span className="text-slate-500">· {r.date} · {USD.format(r.amount)}</span>
                      </span>
                      <span className="hidden text-slate-500 sm:inline">{r.reasons[0]?.label}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/merchant" className="mt-3 inline-block text-xs text-indigo-600 hover:underline">
                Review them on Check a CSV
              </Link>
            </Card>
          </div>
        </>
      )}

      <div className="mt-4">
        <Card title={`Message checks (${stats.checks.total})`}>
          <LevelBar levels={stats.checks.levels} />
          {stats.checks.recent.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {stats.checks.recent.map((c) => (
                <li key={c.at} className="flex items-center gap-3 py-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${LEVEL_DOT[c.level]}`} title={LEVEL_LABEL[c.level]} />
                  <span className="w-8 font-semibold">{c.score}</span>
                  <span className="flex-1 text-slate-700">{c.topReason || "No warning signs"}</span>
                  <span className="text-xs text-slate-400">{new Date(c.at).toLocaleTimeString()}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">Only the score and top reason are saved, never the message itself.</p>
        </Card>
      </div>

      {(csv || stats.checks.total > 0) && (
        <button onClick={clear} className="mt-6 text-xs text-slate-500 underline hover:text-slate-700">
          Clear saved results
        </button>
      )}
    </div>
  );
}
