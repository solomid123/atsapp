import { readFile } from "node:fs/promises";
import { extname } from "node:path";

/**
 * Reads a CV file and returns plain text. Supports .pdf, .docx, .txt, .md.
 * PDFs are parsed with pdf-parse, DOCX with mammoth.
 */
export async function readCV(path: string): Promise<string> {
  const ext = extname(path).toLowerCase();
  if (ext === ".txt" || ext === ".md" || ext === "") {
    return (await readFile(path, "utf8")).trim();
  }
  if (ext === ".pdf") {
    const { default: pdfParse } = await import("pdf-parse");
    const buf = await readFile(path);
    const parsed = await pdfParse(buf);
    return parsed.text.trim();
  }
  if (ext === ".docx") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ path });
    return value.trim();
  }
  throw new Error(`Unsupported CV file type: ${ext}`);
}

export async function readJD(path: string): Promise<string> {
  return (await readFile(path, "utf8")).trim();
}
