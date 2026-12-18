"use client";

// Dashboard: a summary of the latest CSV check and recent message checks.
// Reads only what was saved in this browser. Nothing comes from a server.

import { useEffect, useState } from "react";
import Link from "next/link";
import { analyzeCsv } from "@/lib/csv/analyze";
import { computeDashboard, type DashboardStats } from "@/lib/dashboard";
import { downloadCsv, downloadFeedbackLog, downloadPdf } from "@/lib/report/download";
import { feedbackLogCsv } from "@/lib/report/feedbackLog";
import { csvAccuracy, messageAccuracy, pct, type CheckAnswer, type MyKeyword, type Watched } from "@/lib/feedback";
import {
  answerCheck, clearAll, clearLearned, loadChecks, loadCsv, loadKeywords, loadWatched, removeKeyword, removeWatched, saveCsv, toSavedCsv,
  type SavedCheck, type SavedCsv,
} from "@/lib/store";
import type { RiskLevel } from "@/lib/types";
import { actionOf } from "@/lib/actions";

const LEVELS: RiskLevel[] = ["block", "review", "safe"];
const LEVEL_BAR: Record<RiskLevel, string> = { block: "bg-rose-500", review: "bg-amber-400", safe: "bg-emerald-500" };
const LEVEL_DOT: Record<RiskLevel, string> = { block: "bg-rose-500", review: "bg-amber-400", safe: "bg-emerald-500" };
const LEVEL_LABEL: Record<RiskLevel, string> = { block: "Block", review: "Review", safe: "Safe" };
const TODO_STYLE: Record<RiskLevel | "manual", string> = {
  block: "bg-rose-600 text-white",
  review: "bg-amber-400 text-amber-950",
  safe: "bg-emerald-100 text-emerald-800",
  manual: "bg-amber-200 text-amber-900",
};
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
  const [checks, setChecks] = useState<SavedCheck[]>([]);
  const [keywords, setKeywords] = useState<MyKeyword[]>([]);
  const [watched, setWatched] = useState<Watched[]>([]);

  function refresh() {
    const csv = loadCsv();
    const all = loadChecks();
    setSaved(csv);
    setChecks(all);
    setStats(computeDashboard(csv, all));
    setKeywords(loadKeywords());
    setWatched(loadWatched());
  }

  function answer(at: string, a: CheckAnswer) {
    answerCheck(at, a);
    refresh();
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

          <section className="mt-3 rounded-xl border border-slate-200 bg-white p-5" data-testid="todo">
            <h2 className="text-sm font-semibold text-slate-700">Your to-do list</h2>
            {csv.todo.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">Nothing left to do. Every flagged row has a status.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {csv.todo.map((t) => (
                  <li key={t.action} className="flex items-center gap-3 text-sm">
                    <span className={`min-w-10 rounded-full px-2.5 py-0.5 text-center text-xs font-bold ${TODO_STYLE[t.level]}`}>
                      {t.count}
                    </span>
                    <span className="font-medium text-slate-800">{t.action}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/merchant" className="mt-3 inline-block text-xs text-indigo-600 hover:underline">
              Open the rows on Check a CSV
            </Link>
          </section>

          <div className="mt-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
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
            <Card title={`Next up (${csv.pending} pending)`}>
              {csv.nextUp.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing pending. Nice work.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {csv.nextUp.map((r) => (
                    <li key={r.key} className="flex items-center gap-3 py-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${LEVEL_DOT[r.level]}`} title={LEVEL_LABEL[r.level]} />
                      <span className="w-36 shrink-0 font-semibold">{actionOf(csv.kind, r)}</span>
                      <span className="flex-1">
                        {r.title} <span className="text-slate-500">· {r.date} · {USD.format(r.amount)}</span>
                      </span>
                      <span className="hidden text-xs text-slate-400 sm:inline">score {r.score}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/merchant" className="mt-3 inline-block text-xs text-indigo-600 hover:underline">
                Review them on Check a CSV
              </Link>
            </Card>
          </div>

          {csv.doubtful > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <span className="font-semibold">Needs a manual check: {csv.doubtful}</span> ({csv.doubtfulPending} pending).
              RiskRadar couldn&apos;t read these rows with confidence, such as a missing amount or an unclear plus or minus
              sign, so it didn&apos;t score them.{" "}
              <Link href="/merchant" className="text-indigo-700 hover:underline">
                Check them on Check a CSV
              </Link>
            </div>
          )}
        </>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Card title="How accurate it's been">
          {(() => {
            const m = messageAccuracy(checks);
            const c = saved ? csvAccuracy(saved.queue, saved.status) : null;
            return (
              <div className="space-y-3 text-sm text-slate-700" data-testid="accuracy">
                <div>
                  <p className="font-medium text-slate-800">
                    Message checks: right {m.right} of {m.answered} you answered ({pct(m.right, m.answered)})
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Caught {m.caught} scams · {m.falseAlarms} false alarms · missed {m.missed} · {m.waiting} waiting for your answer
                  </p>
                </div>
                {c && (
                  <div>
                    <p className="font-medium text-slate-800">
                      Latest file: {c.confirmed} of {c.reviewed} reviewed flags were real ({pct(c.confirmed, c.reviewed)})
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {c.fine} marked as fine · {c.pending} not reviewed yet
                    </p>
                  </div>
                )}
                {checks.length + (saved?.queue.length ?? 0) > 0 && (
                  <button
                    onClick={() => downloadFeedbackLog(feedbackLogCsv(checks, saved))}
                    className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs hover:bg-slate-100"
                  >
                    Download feedback log
                  </button>
                )}
              </div>
            );
          })()}
        </Card>

        <Card title="What RiskRadar learned from you">
          {keywords.length === 0 && watched.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nothing yet. After a check, tap &quot;It was a scam&quot; and add the words that gave it away. On Check a CSV,
              confirm a fraud row and tap &quot;Remember&quot;.
            </p>
          ) : (
            <div className="space-y-3 text-sm">
              {keywords.length > 0 && (
                <div>
                  <p className="text-xs text-slate-500">Phrases your message checks look for ({keywords.length})</p>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {keywords.map((k) => (
                      <li key={k.term} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5">
                        {k.term}
                        <button onClick={() => setKeywords(removeKeyword(k.term))} aria-label={`Remove ${k.term}`}
                          className="text-slate-400 hover:text-slate-700">×</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {watched.length > 0 && (
                <div>
                  <p className="text-xs text-slate-500">Merchants and customers your CSV checks flag ({watched.length})</p>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {watched.map((w) => (
                      <li key={`${w.kind}:${w.key}`} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5">
                        {w.label}
                        <button onClick={() => setWatched(removeWatched(w.kind, w.key))} aria-label={`Remove ${w.label}`}
                          className="text-slate-400 hover:text-slate-700">×</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <button onClick={() => { clearLearned(); refresh(); }} className="text-xs text-slate-500 underline hover:text-slate-700">
                Forget all of these
              </button>
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">These only add warnings. They never make something look safer.</p>
        </Card>
      </div>

      <div className="mt-4">
        <Card title={`Message checks (${stats.checks.total})`}>
          <LevelBar levels={stats.checks.levels} />
          {checks.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {checks.slice(0, 8).map((c) => (
                <li key={c.at} className="flex flex-wrap items-center gap-3 py-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${LEVEL_DOT[c.level]}`} title={LEVEL_LABEL[c.level]} />
                  <span className="w-14 text-xs font-semibold">{LEVEL_LABEL[c.level]}</span>
                  <span className="flex-1 text-slate-700">{c.topReason || "No warning signs"}</span>
                  <span className="text-xs text-slate-400">{new Date(c.at).toLocaleString()}</span>
                  {c.answer && c.answer !== "unsure" ? (
                    <span className="text-xs text-slate-600">You said: {c.answer === "scam" ? "scam" : "fine"}</span>
                  ) : (
                    <span className="flex gap-1 text-xs">
                      <span className="text-slate-500">Was it a scam?</span>
                      <button onClick={() => answer(c.at, "scam")} className="rounded border border-slate-300 px-2 hover:bg-slate-100">Yes</button>
                      <button onClick={() => answer(c.at, "fine")} className="rounded border border-slate-300 px-2 hover:bg-slate-100">No</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Only the level, score, top reason and your answer are saved, never the message itself.
          </p>
        </Card>
      </div>

      {(csv || stats.checks.total > 0) && (
        <button onClick={clear} className="mt-6 text-xs text-slate-500 underline hover:text-slate-700">
          Clear saved results
        </button>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Results are saved only in this browser. On a shared computer, clear them when you are done.
      </p>
    </div>
  );
}
