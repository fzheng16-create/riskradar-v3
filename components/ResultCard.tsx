import type { AnalyzeResult, RiskLevel } from "@/lib/types";
import { VERDICT } from "@/lib/actions";

const LEVEL_STYLE: Record<RiskLevel, { label: string; box: string; title: string; num: string; icon: string }> = {
  block: { label: "Block", box: "border-rose-200 bg-rose-50", title: "text-rose-900", num: "bg-rose-600", icon: "✕" },
  review: { label: "Review", box: "border-amber-200 bg-amber-50", title: "text-amber-900", num: "bg-amber-500", icon: "!" },
  safe: { label: "Safe", box: "border-emerald-200 bg-emerald-50", title: "text-emerald-900", num: "bg-emerald-600", icon: "✓" },
};

export default function ResultCard({ result }: { result: AnalyzeResult }) {
  const s = LEVEL_STYLE[result.level];
  // Older API responses have no verdict or steps; fall back so the page still works.
  const verdict = result.verdict ?? VERDICT[result.level];
  const steps = result.steps?.length ? result.steps : result.advice;

  return (
    <section className="mt-6 space-y-4" aria-live="polite">
      <div className={`rounded-xl border p-5 ${s.box}`}>
        <div className="flex items-start gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white ${s.num}`} aria-hidden>
            {s.icon}
          </span>
          <div className="flex-1">
            <p className={`text-xl font-bold ${s.title}`} data-testid="verdict">
              {verdict.title}
            </p>
            <p className="mt-0.5 text-sm text-slate-700">{verdict.detail}</p>
          </div>
        </div>

        <h3 className="mt-5 text-sm font-semibold text-slate-800">Do this now</h3>
        <ol className="mt-2 space-y-2">
          {steps.map((step, i) => (
            <li key={step} className="flex gap-3 rounded-lg bg-white p-3 text-sm text-slate-800 shadow-sm">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${s.num}`}>
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>

      {result.reasons.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-semibold">Why</h3>
          <ul className="mt-2 space-y-3">
            {result.reasons.map((r) => (
              <li key={r.ruleId} className="rounded-lg bg-slate-50 p-3">
                <p className="text-sm font-medium">{r.label}</p>
                <p className="mt-1 text-sm text-slate-700">{r.explanation}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-slate-500">
        Risk score for reference: <span className="font-semibold text-slate-700" data-testid="score">{result.score}</span> / 100 (
        <span data-testid="level">{s.label}</span>). 0 to 29 is safe, 30 to 59 needs a check, 60 or more is likely a scam.
      </p>
    </section>
  );
}
