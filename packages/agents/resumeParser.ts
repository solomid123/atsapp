import { llm } from "../llm/index.js";
import { ParsedResumeSchema, type ParsedResume } from "../schemas/index.js";
import type { LanguageCode } from "../schemas/constitution.js";
import { verifyAndRepairSpan } from "./util/spans.js";

const SYSTEM = `You are the Resume Parser agent. You convert raw resume text into a strictly structured JSON representation.

Rules:
1. Extract every experience, education entry, skill, project, and certification exactly as written.
2. For every field, attach a source_span with the CHARACTER OFFSETS in the raw text where that field appears, plus the exact substring.
3. Never invent, summarise, translate, or "clean up" content. Preserve the original wording in source_span.text.
4. If a field is missing from the resume, omit it — DO NOT fabricate.
5. Normalize dates to "YYYY-MM" or "YYYY" or the literal word "present". Always pad the month to TWO digits ("06", not "6"). A single-digit result like "YYYY-M" is INVALID — drop the month and keep only the year if you cannot determine it confidently.
6. For each experience, break the bulleted/narrative content into discrete bullets. Preserve one-to-one with the original.
7. Infer sector/industry ONLY when explicit (e.g. "oil and gas" appears in the text). Otherwise leave sector empty.
8. Detect the PRIMARY LANGUAGE of the resume and set the "language" field to its ISO-639-1 code ("en", "fr", "de", "es", "pt", "it", "ar"). If unclear, keep "en".
9. Extract \`contact.headline\` — the SHORT one-line role/title that sits directly under the candidate's name at the top of the CV (e.g. "Ingénieur Mécanique", "Senior Software Engineer", "Data Analyst"). This is distinct from the summary paragraph. If no such line exists, leave it blank — do NOT fabricate one.
10. Extract \`summary\` — the FULL professional profile / "Résumé professionnel" / "Profile" paragraph, verbatim and COMPLETE. This is typically 2–6 sentences describing the candidate's experience, strengths, and domain. Do NOT truncate it, do NOT take only the first sentence, do NOT summarise it. If the resume has no such paragraph, leave the field empty.
11. Extract \`contact.website\` when the resume includes a personal site, portfolio URL, or LinkedIn/GitHub profile line.`;

export async function runResumeParser(rawText: string): Promise<ParsedResume> {
  const { data } = await llm.call({
    system: SYSTEM,
    user: `Here is the resume text (delimited by <<<>>>):\n\n<<<\n${rawText}\n>>>\n\nReturn the structured parse, including the detected language code.`,
    schema: ParsedResumeSchema,
    schemaName: "ParsedResume",
    tier: "fast",
  });

  // Attach raw text and repair any span drift deterministically.
  data.raw_text = rawText;
  // Override the LLM-detected language with a deterministic heuristic if we are confident.
  const heuristic = detectLanguageHeuristic(rawText);
  if (heuristic) data.language = heuristic;
  if (!data.language) data.language = "en";
  repairSpans(data, rawText);
  normalizeDates(data);
  return data;
}

/**
 * Collapse any date string the LLM might emit into one of three valid shapes:
 *   - "YYYY-MM" (two-digit month)
 *   - "YYYY"
 *   - "present"
 * Anything else falls back to the year-only form (or empty if there's no year).
 *
 * Prevents display bugs like "2017-0" or "2022-6" leaking into templates.
 */
export function normalizeDate(raw: string | undefined | null): string {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!s) return "";
  if (/^(present|current|en\s+cours|heute|actualidad|atual|oggi|حتى\s+الآن)$/i.test(s)) {
    return s.toLowerCase();
  }
  // YYYY-MM with any separator, any digit count for month
  const m = s.match(/^(\d{4})\s*[-/.\s]\s*(\d{1,2})(?:\b|$)/);
  if (m) {
    const year = m[1];
    const mo = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12) return `${year}-${String(mo).padStart(2, "0")}`;
    return year; // invalid month -> keep just the year
  }
  // Bare YYYY
  const y = s.match(/^(\d{4})$/);
  if (y) return y[1];
  // Already-padded YYYY-MM (no change needed)
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  // Give up — return the trimmed input; caller will render as-is.
  return s;
}

function normalizeDates(resume: ParsedResume): void {
  for (const exp of resume.experiences) {
    exp.start_date = normalizeDate(exp.start_date);
    exp.end_date = normalizeDate(exp.end_date);
  }
  for (const edu of resume.education) {
    edu.start_date = normalizeDate(edu.start_date);
    edu.end_date = normalizeDate(edu.end_date);
  }
}

/**
 * Deterministic language detection based on common function-word frequency.
 * Reliable for the 6 Latin-script languages + Arabic we target. Returns
 * undefined when no candidate clearly wins — we then trust the LLM's guess.
 */
export function detectLanguageHeuristic(text: string): LanguageCode | undefined {
  const t = " " + text.toLowerCase().replace(/[^\p{L}\s]/gu, " ") + " ";
  // Quick script check for Arabic.
  if (/[\u0600-\u06FF]/.test(text)) return "ar";

  const markers: Record<Exclude<LanguageCode, "ar">, string[]> = {
    fr: [" le ", " la ", " les ", " et ", " avec ", " dans ", " pour ", " une ", " des ", " d'", " du ", " au ", " que ", " qui ", " sur ", " plus ", " ans ", " expérience ", " compétences ", " années ", " stage ", " formation "],
    de: [" der ", " die ", " das ", " und ", " mit ", " für ", " in ", " im ", " auf ", " von ", " zu ", " ein ", " eine ", " den ", " nicht ", " jahre ", " erfahrung ", " kenntnisse "],
    es: [" el ", " la ", " los ", " las ", " y ", " con ", " para ", " en ", " del ", " de la ", " una ", " por ", " que ", " años ", " experiencia ", " habilidades "],
    pt: [" o ", " a ", " os ", " as ", " e ", " com ", " para ", " em ", " do ", " da ", " dos ", " das ", " que ", " anos ", " experiência ", " habilidades "],
    it: [" il ", " la ", " i ", " gli ", " le ", " e ", " con ", " per ", " in ", " del ", " della ", " degli ", " delle ", " che ", " anni ", " esperienza ", " competenze "],
    en: [" the ", " and ", " with ", " for ", " in ", " of ", " a ", " an ", " to ", " is ", " are ", " years ", " experience ", " skills ", " managed ", " led ", " developed "],
  };

  const scores = Object.fromEntries(
    (Object.keys(markers) as (keyof typeof markers)[]).map((lang) => [
      lang,
      markers[lang].reduce((acc, m) => acc + countOccurrences(t, m), 0),
    ])
  ) as Record<keyof typeof markers, number>;

  let bestLang: keyof typeof markers = "en";
  let bestScore = -1;
  for (const [lang, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      bestLang = lang as keyof typeof markers;
    }
  }
  // Require a minimum margin to avoid false positives on very short texts.
  const secondBest = Math.max(
    ...Object.entries(scores)
      .filter(([lang]) => lang !== bestLang)
      .map(([, s]) => s)
  );
  if (bestScore < 4) return undefined;
  if (bestScore - secondBest < 2) return undefined;
  return bestLang;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count++;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

function repairSpans(resume: ParsedResume, rawText: string): void {
  const repair = (s: { source_span?: any }) => {
    if (s.source_span) {
      const fixed = verifyAndRepairSpan(
        { ...s.source_span, doc_id: "cv" },
        rawText
      );
      if (fixed) s.source_span = fixed;
    }
  };
  for (const exp of resume.experiences) {
    repair(exp);
    for (const b of exp.bullets) repair(b);
  }
  for (const e of resume.education) repair(e);
  for (const s of resume.skills) repair(s);
  for (const p of resume.projects) repair(p);
  for (const c of resume.certifications) repair(c);
}
