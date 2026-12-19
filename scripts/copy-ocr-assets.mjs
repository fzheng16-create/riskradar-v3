// Copies the open-source text reader (Tesseract.js) and its English and Chinese
// language files into public/ocr, so screenshots are read entirely on RiskRadar's
// own site: no outside download, and the image never leaves the browser.
// Runs after every `npm install` / `npm ci` (see "postinstall" in package.json).

import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const mod = (...p) => join(root, "node_modules", ...p);
const out = (...p) => join(root, "public", "ocr", ...p);

if (!existsSync(mod("tesseract.js"))) {
  console.log("copy-ocr-assets: tesseract.js not installed yet, skipping");
  process.exit(0);
}

mkdirSync(out("core"), { recursive: true });
mkdirSync(out("lang"), { recursive: true });

copyFileSync(mod("tesseract.js", "dist", "worker.min.js"), out("worker.min.js"));

// Tesseract.js picks the fastest build the browser supports, so every *.wasm.js build goes in.
for (const f of readdirSync(mod("tesseract.js-core"))) {
  if (f.endsWith(".wasm.js")) copyFileSync(mod("tesseract.js-core", f), out("core", f));
}

for (const lang of ["eng", "chi_sim"]) {
  const f = `${lang}.traineddata.gz`;
  copyFileSync(mod("@tesseract.js-data", lang, "4.0.0_best_int", f), out("lang", f));
}

console.log("copy-ocr-assets: text reader copied to public/ocr");
