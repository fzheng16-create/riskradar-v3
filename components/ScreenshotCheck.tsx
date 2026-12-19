"use client";

// Screenshot check (v3.6). Drop, choose or paste a screenshot of a LinkedIn message,
// WeChat chat, text or email. The text is read in the browser and handed to the
// normal message check. The image itself is never uploaded.

import { useEffect, useRef, useState } from "react";
import { cleanOcrText, imageProblem, OCR_LANGS, OCR_PATHS } from "@/lib/ocr";

export default function ScreenshotCheck({ onText }: { onText: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  async function read(file: File) {
    if (busyRef.current) return;
    setError(null);
    const problem = imageProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setStatus("Getting the text reader ready…");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker(OCR_LANGS, 1, {
        ...OCR_PATHS,
        logger: (m: { status: string; progress: number }) => {
          if (m.status === "recognizing text") setStatus(`Reading the text… ${Math.round(m.progress * 100)}%`);
        },
      });
      try {
        const { data } = await worker.recognize(file);
        const text = cleanOcrText(data.text);
        if (!text) setError("No text found in that image. Try a clearer screenshot, or paste the text instead.");
        else onText(text);
      } finally {
        await worker.terminate();
      }
    } catch {
      setError("Couldn't read that screenshot. Try again, or paste the text instead.");
    } finally {
      busyRef.current = false;
      setBusy(false);
      setStatus(null);
    }
  }

  // Paste a screenshot anywhere on the page (for example after Shift + Control + Command + 4 on a Mac).
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (!file) return; // plain text paste: leave it alone
      e.preventDefault();
      void read(file);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
    // read only uses refs and setters, so it's safe to bind once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      data-testid="screenshot-check"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void read(file);
      }}
      className={`mt-3 rounded-lg border-2 border-dashed p-4 text-sm ${
        dragging ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white"
      }`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-slate-800">Or check a screenshot</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="rounded border border-slate-300 bg-white px-3 py-1 hover:bg-slate-100 disabled:opacity-50"
        >
          Choose image
        </button>
        <span className="text-slate-500">drop it here, or paste it with Command + V</span>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // allow the same file again
            if (file) void read(file);
          }}
        />
      </div>
      <p className="mt-1 text-xs text-slate-500">
        For LinkedIn messages, WeChat chats, texts or emails. Your screenshot stays in your browser: only the text it finds is
        checked, like a pasted message.
      </p>
      {status && (
        <p className="mt-2 text-sm text-indigo-700" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
