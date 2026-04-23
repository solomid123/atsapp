import { readFileSync, writeFileSync } from "node:fs";
import { renderHtmlToPdf, closeBrowser } from "../packages/pipeline/renderPdf.js";

const inPath = process.argv[2];
const outPath = process.argv[3];
if (!inPath || !outPath) {
  console.error("Usage: tsx scripts/render-pdf.ts <input.html> <output.pdf>");
  process.exit(1);
}
const html = readFileSync(inPath, "utf8");
const pdf = await renderHtmlToPdf(html);
writeFileSync(outPath, new Uint8Array(pdf));
console.log(`Wrote ${pdf.length} bytes → ${outPath}`);
await closeBrowser();
