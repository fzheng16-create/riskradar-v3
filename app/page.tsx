"use client";

import { useState } from "react";
import ResultCard from "@/components/ResultCard";
import FeedbackBox from "@/components/FeedbackBox";
import ScreenshotCheck from "@/components/ScreenshotCheck";
import { loadKeywords, saveCheck } from "@/lib/store";
import { SAMPLES } from "@/data/samples";
import { MAX_TEXT_LENGTH } from "@/lib/limits";
import type { AnalyzeInput, AnalyzeResult } from "@/lib/types";

type Ctx = NonNullable<AnalyzeInput["context"]>;

export default function CheckPage() {
  const [text, setText] = useState("");
  const [showMoney, setShowMoney] = useState(false);
  const [ctx, setCtx] = useState<Ctx>({});
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [fromImage, setFromImage] = useState(false);

  async function check(t: string = text, withMoney: boolean = showMoney) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: t,
          context: withMoney ? ctx : undefined,
          myKeywords: loadKeywords().map((k) => k.term), // phrases you flagged before; used for this check only
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "The checker isn't responding right now. Please try again in a minute.");
      setResult(data);
      const r = data as AnalyzeResult;
      const at = new Date().toISOString();
      saveCheck({ at, score: r.score, level: r.level, topReason: r.reasons[0]?.label ?? "" });
      setCheckedAt(at);
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function loadSample(i: number) {
    const s = SAMPLES[i];
    setText(s.input.text);
    setShowMoney(Boolean(s.input.context));
    setCtx(s.input.context ?? {});
    setResult(null);
    setFromImage(false);
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Is this a scam?</h1>
      <p className="mt-1 text-slate-600">
        Paste a text, email, job offer, link or payment request, or drop in a screenshot. You&apos;ll get a clear answer, the exact steps to take now, and why.
      </p>

      <textarea
        className="mt-4 h-40 w-full rounded-lg border border-slate-300 bg-white p-3 focus:border-indigo-500 focus:outline-none"
        placeholder="e.g. Your package is on hold. Pay the $1.99 fee here: ..."
        value={text}
        maxLength={MAX_TEXT_LENGTH}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null); // the old result no longer matches the text
          setFromImage(false);
        }}
      />
      {fromImage && (
        <p className="text-xs text-indigo-700">
          Read from your screenshot. If a word came out wrong, fix it above and press Check risk again.
        </p>
      )}

      <ScreenshotCheck
        onText={(t) => {
          const clipped = t.slice(0, MAX_TEXT_LENGTH);
          setText(clipped);
          setShowMoney(false);
          setCtx({});
          setResult(null);
          setFromImage(true);
          void check(clipped, false);
        }}
      />
      {text.length > MAX_TEXT_LENGTH - 500 && (
        <p className="text-right text-xs text-slate-500">
          {text.length} / {MAX_TEXT_LENGTH} characters
        </p>
      )}

      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <span className="py-1 text-slate-500">Try an example:</span>
        {SAMPLES.map((s, i) => (
          <button
            key={s.name}
            onClick={() => loadSample(i)}
            className="rounded-full border border-slate-300 bg-white px-3 py-1 hover:bg-slate-100"
          >
            {s.name}
          </button>
        ))}
      </div>

      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={showMoney} onChange={(e) => setShowMoney(e.target.checked)} />
        Someone is asking me to send money
      </label>

      {showMoney && (
        <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            Amount asked ($)
            <input
              type="number"
              min={0}
              className="rounded border border-slate-300 p-2"
              value={ctx.amount ?? ""}
              onChange={(e) => {
                setCtx({ ...ctx, amount: e.target.value ? Number(e.target.value) : undefined });
                setResult(null);
              }}
            />
          </label>
          <label className="flex flex-col gap-1">
            Usual amount ($), if you know it
            <input
              type="number"
              min={0}
              className="rounded border border-slate-300 p-2"
              value={ctx.usualAmount ?? ""}
              onChange={(e) => {
                setCtx({ ...ctx, usualAmount: e.target.value ? Number(e.target.value) : undefined });
                setResult(null);
              }}
            />
          </label>
          {(
            [
              ["newPayee", "I've never paid this person or account before"],
              ["crossBorder", "The money goes to another country"],
              ["newDevice", "They want me to use a new app or device"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={Boolean(ctx[key])}
                onChange={(e) => setCtx({ ...ctx, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      )}

      <button
        onClick={() => check()}
        disabled={loading || text.trim().length === 0}
        className="mt-4 rounded-lg bg-indigo-600 px-5 py-2 font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        {loading ? "Checking..." : "Check risk"}
      </button>

      {error && <p className="mt-4 text-sm text-rose-600">{error}</p>}
      {result && <ResultCard result={result} />}
      {result && checkedAt && <FeedbackBox key={checkedAt} at={checkedAt} level={result.level} />}
    </div>
  );
}
