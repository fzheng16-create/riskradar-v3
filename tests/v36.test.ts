// v3.6: screenshot check. The reader runs on RiskRadar's own files and its text goes through the normal check.
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createWorker } from "tesseract.js";
import { analyze } from "@/lib/analyze";
import { cleanOcrText, imageProblem, OCR_LANGS, OCR_PATHS } from "@/lib/ocr";

const pub = (p: string) => join(process.cwd(), "public", p);

describe("cleaning what the text reader returns", () => {
  it("joins wrapped lines and keeps paragraphs", () => {
    expect(cleanOcrText("A $50 registration fee\nunlocks your first tasks.\n\nThanks")).toBe(
      "A $50 registration fee unlocks your first tasks.\n\nThanks",
    );
  });
  it("removes spaces between Chinese characters", () => {
    expect(cleanOcrText("先 交 200 元 押金\n就 能 开始 做 任务 ， 加 微 信 abc123")).toBe("先交 200 元押金就能开始做任务，加微信 abc123");
  });
  it("turns a lone | into I", () => {
    expect(cleanOcrText("Hi! | am a recruiter")).toBe("Hi! I am a recruiter");
  });
  it("returns empty text for an empty image", () => {
    expect(cleanOcrText(" \n \n")).toBe("");
  });
});

describe("which images are accepted", () => {
  it("takes PNG, JPG and WebP up to 10 MB", () => {
    expect(imageProblem({ type: "image/png", size: 1000 })).toBeNull();
    expect(imageProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
    expect(imageProblem({ type: "image/heic", size: 1000 })).toMatch(/PNG, JPG or WebP/);
    expect(imageProblem({ type: "image/png", size: 11 * 1024 * 1024 })).toMatch(/over 10 MB/);
  });
});

describe("the reader's files are on RiskRadar's own site", () => {
  it("copies the worker, the core and both languages into public/ocr", () => {
    expect(OCR_PATHS.workerPath.startsWith("/ocr/")).toBe(true);
    expect(existsSync(pub("ocr/worker.min.js"))).toBe(true);
    for (const f of ["tesseract-core.wasm.js", "tesseract-core-simd.wasm.js", "tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"])
      expect(existsSync(pub(`ocr/core/${f}`))).toBe(true);
    for (const l of OCR_LANGS) expect(existsSync(pub(`ocr/lang/${l}.traineddata.gz`))).toBe(true);
  });
});

describe("reading real screenshots", () => {
  async function read(file: string) {
    const worker = await createWorker(OCR_LANGS, 1, { langPath: pub("ocr/lang"), cacheMethod: "none" });
    try {
      const { data } = await worker.recognize(join(process.cwd(), "tests/fixtures", file));
      return cleanOcrText(data.text);
    } finally {
      await worker.terminate();
    }
  }

  it("an English job scam screenshot comes out as a likely scam", async () => {
    const text = await read("job-scam-screenshot.png");
    expect(text).toMatch(/registration fee unlocks/i);
    const r = analyze({ text });
    expect(r.level).toBe("block");
    expect(r.reasons[0].ruleId).toBe("job_upfront_fee");
  }, 90_000);

  it("a Chinese part-time task scam screenshot comes out as a likely scam", async () => {
    const text = await read("zh-part-time-screenshot.png");
    expect(text).toContain("押金");
    expect(analyze({ text }).level).toBe("block");
  }, 90_000);
});
