// Screenshot check (v3.6): read the text in a screenshot, then run the same message check.
// The text reader (Tesseract.js, open source) runs in the browser from RiskRadar's own
// files in public/ocr, so the image is never uploaded anywhere.

export const OCR_LANGS = ["eng", "chi_sim"];

/** Where the browser loads the text reader from: RiskRadar's own site, not a CDN. */
export const OCR_PATHS = {
  workerPath: "/ocr/worker.min.js",
  corePath: "/ocr/core",
  langPath: "/ocr/lang",
};

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const CJK = "\\u3000-\\u303f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff00-\\uffef";

/**
 * Tidy what the text reader returns so the rules can match it like pasted text:
 * - join lines that a screenshot wrapped, keeping blank-line paragraph breaks
 * - remove the spaces the reader puts between Chinese characters ("押 金" -> "押金")
 * - a lone "|" between words is almost always a capital I
 */
export function cleanOcrText(raw: string): string {
  const paragraphs = raw
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join(" ")
        .replace(new RegExp(`([${CJK}])\\s+(?=[${CJK}])`, "g"), "$1")
        .replace(/(^|\s)\|(?=\s)/g, "$1I")
        .replace(/[ \t]+/g, " ")
        .trim(),
    )
    .filter(Boolean);
  return paragraphs.join("\n\n");
}

/** Why an image can't be read, or null when it's fine. */
export function imageProblem(file: { type: string; size: number }): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Use a PNG, JPG or WebP screenshot.";
  if (file.size > MAX_IMAGE_BYTES) return "That image is over 10 MB. Try a smaller screenshot.";
  return null;
}
