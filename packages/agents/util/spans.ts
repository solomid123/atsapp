import type { SourceSpan } from "../../schemas/index.js";

/**
 * Deterministic span verification & repair.
 *
 * LLMs frequently return spans whose start/end indexes don't perfectly match
 * the original text. We repair them by searching for the claimed text in the doc
 * via exact match first, then whitespace-normalized fuzzy match.
 */

export function verifyAndRepairSpan(
  span: SourceSpan,
  docText: string
): SourceSpan | null {
  // 1. Exact match at the claimed location.
  if (
    span.start >= 0 &&
    span.end <= docText.length &&
    docText.slice(span.start, span.end) === span.text
  ) {
    return span;
  }
  // 2. Exact substring search anywhere in the doc.
  const exactIdx = docText.indexOf(span.text);
  if (exactIdx >= 0) {
    return {
      ...span,
      start: exactIdx,
      end: exactIdx + span.text.length,
    };
  }
  // 3. Whitespace-normalized search.
  const normDoc = docText.replace(/\s+/g, " ");
  const normText = span.text.replace(/\s+/g, " ").trim();
  if (normText.length === 0) return null;
  const normIdx = normDoc.indexOf(normText);
  if (normIdx >= 0) {
    // Map back to the original doc: since we only collapsed whitespace, character
    // positions approximately align; use original doc search starting near normIdx.
    const back = docText.indexOf(normText);
    if (back >= 0) {
      return {
        ...span,
        start: back,
        end: back + normText.length,
        text: normText,
      };
    }
  }
  return null;
}

/**
 * True if the claim text is meaningfully supported by the concatenation of the given spans
 * (fuzzy containment of keyphrases).
 */
export function claimIsSupported(claim: string, spans: SourceSpan[]): boolean {
  const evidence = spans
    .map((s) => s.text)
    .join(" ")
    .toLowerCase();
  const tokens = claim
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 3);
  if (tokens.length === 0) return false;
  const hits = tokens.filter((t) => evidence.includes(t)).length;
  return hits / tokens.length >= 0.5;
}
