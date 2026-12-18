import type { AnalyzeResult, RiskLevel } from "@/lib/types";

const LEVEL_STYLE: Record<RiskLevel, { label: string; badge: string; bar: string; headline: string }> = {
  safe: { label: "Safe", badge: "bg-emerald-100 text-emerald-800", bar: "bg-emerald-500", headline: "Looks okay" },
  review: { label: "Review", badge: "bg-amber-100 text-amber-800", bar: "bg-amber-500", headline: "Check before you act" },
  block: { label: "Block", badge: "bg-rose-100 text-rose-800", bar: "bg-rose-500", headline: "Likely a scam" },
};

export default function ResultCard({ result }: { result: AnalyzeResult }) {
  const s = LEVEL_STYLE[result.level];
  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-live="polite">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-slate-500">Risk score</p>
          <p className="text-4xl font-bold" data-testid="score">
            {result.score}
            <span className="text-lg font-normal text-slate-400"> / 100</span>
          </p>
        </div>
        <div className="text-right">
          <span className={`rounded-full px-3 py-1 text-sm font-medium ${s.badge}`} data-testid="level">
            {s.label}
          </span>
          <p className="mt-2 text-sm font-medium">{s.headline}</p>
        </div>
      </div>

      <div className="mt-4 h-2 w-full rounded-full bg-slate-100">
        <div className={`h-2 rounded-full ${s.bar}`} style={{ width: `${Math.max(result.score, 2)}%` }} />
      </div>

      {result.reasons.length > 0 && (
        <div className="mt-6">
          <h3 className="font-semibold">Why</h3>
          <ul className="mt-2 space-y-3">
            {result.reasons.map((r) => (
              <li key={r.ruleId} className="rounded-lg bg-slate-50 p-3">
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>{r.label}</span>
                  <span className="text-slate-500">+{r.points}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700">{r.explanation}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6">
        <h3 className="font-semibold">What to do next</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {result.advice.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
