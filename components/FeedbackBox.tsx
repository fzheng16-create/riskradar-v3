"use client";

// Asks after a check whether RiskRadar was right, and lets the user teach it phrases to watch for.
// Saved only in this browser. The message itself is never saved.

import { useState } from "react";
import { parseTerms, type CheckAnswer } from "@/lib/feedback";
import { addKeywords, answerCheck } from "@/lib/store";
import type { RiskLevel } from "@/lib/types";

const BUTTONS: { answer: CheckAnswer; label: string }[] = [
  { answer: "scam", label: "It was a scam" },
  { answer: "fine", label: "It was fine" },
  { answer: "unsure", label: "Not sure yet" },
];

export default function FeedbackBox({ at, level }: { at: string; level: RiskLevel }) {
  const [answer, setAnswer] = useState<CheckAnswer | null>(null);
  const [terms, setTerms] = useState("");
  const [note, setNote] = useState<string | null>(null);

  function choose(a: CheckAnswer) {
    answerCheck(at, a);
    setAnswer(a);
    setNote(null);
  }

  function remember() {
    const { terms: clean, rejected } = parseTerms(terms);
    if (clean.length > 0) addKeywords(clean);
    setTerms("");
    setNote(
      (clean.length > 0 ? `Saved: ${clean.join(", ")}. Your next checks will look for ${clean.length === 1 ? "it" : "them"}.` : "") +
        (rejected.length > 0 ? ` Left out ${rejected.join(", ")}: use 3 to 60 characters, and no emails, phone or account numbers.` : ""),
    );
  }

  const flagged = level !== "safe";
  const thanks =
    answer === "scam"
      ? flagged
        ? "Thanks. This counts as a scam RiskRadar caught."
        : "Sorry it missed this one. This counts as a missed scam."
      : answer === "fine"
        ? flagged
          ? "Thanks. This counts as a false alarm."
          : "Thanks. This counts as a correct all-clear."
        : answer === "unsure"
          ? "No problem. You can answer later on the Dashboard."
          : null;

  return (
    <section className="mt-4 rounded-xl border border-slate-200 bg-white p-5" data-testid="feedback">
      <h3 className="font-semibold">Was this right?</h3>
      <p className="mt-1 text-sm text-slate-600">
        Tell us once you know, now or later on the Dashboard. Your answers show how accurate RiskRadar is for you.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {BUTTONS.map((b) => (
          <button
            key={b.answer}
            onClick={() => choose(b.answer)}
            aria-pressed={answer === b.answer}
            className={`rounded-full border px-3 py-1 text-sm ${
              answer === b.answer ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white hover:bg-slate-100"
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>
      {thanks && <p className="mt-3 text-sm text-slate-700">{thanks}</p>}

      {answer === "scam" && (
        <div className="mt-4">
          <label className="text-sm font-medium" htmlFor="kw">
            Which words or links gave it away? RiskRadar will watch for them in your next checks.
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="kw"
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              placeholder="e.g. toll payment, ezpass-help.top"
              className="flex-1 rounded border border-slate-300 p-2 text-sm"
              maxLength={300}
            />
            <button
              onClick={remember}
              disabled={terms.trim().length === 0}
              className="rounded bg-indigo-600 px-3 py-1 text-sm font-medium text-white hover:bg-indigo-700 disabled:bg-slate-300"
            >
              Remember these
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Separate with commas. Saved only in this browser. Don&apos;t enter names, emails, phone or account numbers.
          </p>
        </div>
      )}
      {note && <p className="mt-2 text-sm text-slate-700">{note}</p>}
    </section>
  );
}
