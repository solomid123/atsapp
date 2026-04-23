/**
 * The Constitution — machine-checkable rules that make truthfulness a system property.
 * These rule IDs are referenced in Verifier reports and in the UI.
 */

export const RULES = {
  R1_IMMUTABLE_FIELDS: {
    id: "R1",
    name: "Immutable Fields",
    description:
      "Company names, sectors/industries, cities, countries, employment dates, " +
      "job titles, degrees, institutions, certifications, and named projects/tools " +
      "that appear in the original CV MUST NOT be altered, reworded, or implied away.",
  },
  R2_EVIDENCE_GATE: {
    id: "R2",
    name: "Evidence Gate",
    description:
      "Every generated bullet must cite at least one source_span from the original CV. " +
      "Bullets without evidence are rejected.",
  },
  R3_NO_FABRICATION: {
    id: "R3",
    name: "No Fabricated Specifics",
    description:
      "The rewriter may describe the candidate's work using the target role's vocabulary and " +
      "applications when the underlying skill is equivalent, written naturally as if the candidate " +
      "performs this work for the target role. The rewriter MUST NOT, however, invent: specific " +
      "employers/customers/programs not present in the CV, certifications/standards/clearances not " +
      "listed in the CV, named products/aircraft/vehicles not present in the CV, or quantified " +
      "domain tenure (e.g. 'N years in aerospace'). The rewrite MUST NOT contain transfer / " +
      "applicability meta-language ('transferable to', 'applicable to', 'skills aligned with', " +
      "'compétences alignées sur', 'applicables à', 'analogous to', etc.) — that language is " +
      "forbidden; write the bullet plainly in the target sector's voice instead.",
  },
  R4_KEYWORD_EVIDENCE: {
    id: "R4",
    name: "Keyword Evidence Rule",
    description:
      "A JD keyword may only be injected into a bullet if the CV contains evidence of the " +
      "underlying skill. Otherwise the keyword is surfaced as an honest skill gap.",
  },
  R5_QUANTIFICATION_HONESTY: {
    id: "R5",
    name: "Quantification Honesty",
    description:
      "Percentages, currency figures, team sizes, and durations may only appear in output " +
      "if they are present in the source CV or explicitly confirmed by the user.",
  },
  R6_SENIORITY_ANCHOR: {
    id: "R6",
    name: "Seniority Anchor",
    description:
      "Job titles are never inflated. A 'Junior Engineer' cannot become a 'Lead Engineer' " +
      "even if the JD requests a lead.",
  },
  R7_TRACEABILITY: {
    id: "R7",
    name: "Traceability",
    description:
      "Every edit must be diffable and carry: original_text, new_text, source_spans, " +
      "rule_applied, and confidence.",
  },
} as const;

export type RuleId = keyof typeof RULES;
export type RuleCode = (typeof RULES)[RuleId]["id"];

/**
 * Supported output languages. "auto" means: detect from CV text.
 * The pipeline fixes the language once (from the CV) and applies the matching
 * tables below for both banned-pattern detection and transfer-phrase validation.
 */
export type LanguageCode = "en" | "fr" | "de" | "es" | "pt" | "it" | "ar";

/**
 * Banned linguistic patterns — regex-checked before the LLM verifier runs.
 * ${domain} is substituted with the JD sector if it differs from CV sector.
 */
export const BANNED_PATTERNS_BY_LANGUAGE: Record<LanguageCode, string[]> = {
  en: [
    "\\b\\$\\{domain\\}\\s+experience\\b",
    "\\bworked\\s+in\\s+\\$\\{domain\\}\\b",
    "\\b\\$\\{domain\\}\\s+background\\b",
    "\\b\\$\\{domain\\}\\s+industry\\s+veteran\\b",
    "\\byears?\\s+in\\s+\\$\\{domain\\}\\b",
    "\\b\\$\\{domain\\}\\s+professional\\b",
  ],
  fr: [
    "\\bexp[ée]rience\\s+(?:dans|en)\\s+(?:le|la|l')?\\s*\\$\\{domain\\}\\b",
    "\\btravaill[ée]\\s+dans\\s+(?:le|la|l')?\\s*\\$\\{domain\\}\\b",
    "\\bann[ée]es?\\s+d[’']exp[ée]rience\\s+(?:dans|en)\\s+(?:le|la|l')?\\s*\\$\\{domain\\}\\b",
    "\\bprofessionnel\\s+(?:du|de|des|de\\s+la)\\s+\\$\\{domain\\}\\b",
    "\\bparcours\\s+(?:dans|en)\\s+(?:le|la|l')?\\s*\\$\\{domain\\}\\b",
  ],
  de: [
    "\\berfahrung\\s+(?:im|in|in\\s+der)\\s+\\$\\{domain\\}\\b",
    "\\bjahre\\s+(?:im|in|in\\s+der)\\s+\\$\\{domain\\}\\b",
    "\\bhintergrund\\s+(?:im|in)\\s+\\$\\{domain\\}\\b",
    "\\bt[äa]tig\\s+(?:im|in)\\s+\\$\\{domain\\}\\b",
  ],
  es: [
    "\\bexperiencia\\s+en\\s+(?:el|la|los|las)?\\s*\\$\\{domain\\}\\b",
    "\\btrabaj[ée]\\s+en\\s+(?:el|la|los|las)?\\s*\\$\\{domain\\}\\b",
    "\\ba[nñ]os\\s+en\\s+(?:el|la|los|las)?\\s*\\$\\{domain\\}\\b",
  ],
  pt: [
    "\\bexperi[êe]ncia\\s+em\\s+(?:o|a|os|as)?\\s*\\$\\{domain\\}\\b",
    "\\btrabalh(?:ei|ou)\\s+em\\s+(?:o|a|os|as)?\\s*\\$\\{domain\\}\\b",
    "\\banos\\s+em\\s+(?:o|a|os|as)?\\s*\\$\\{domain\\}\\b",
  ],
  it: [
    "\\besperienza\\s+(?:nel|nella|in)\\s+\\$\\{domain\\}\\b",
    "\\blavorato\\s+(?:nel|nella|in)\\s+\\$\\{domain\\}\\b",
    "\\banni\\s+(?:nel|nella|in)\\s+\\$\\{domain\\}\\b",
  ],
  ar: [
    "خبرة\\s+في\\s+\\$\\{domain\\}",
    "سنوات\\s+في\\s+\\$\\{domain\\}",
    "عمل(?:ت|ه)?\\s+في\\s+\\$\\{domain\\}",
  ],
};

/**
 * Transfer / applicability meta-language that is FORBIDDEN in the output.
 * The rewriter must write in the target sector's voice directly, not talk about
 * "transferring" or "applying" skills. These phrases are blocked hard.
 */
export const TRANSFER_META_BANNED_BY_LANGUAGE: Record<LanguageCode, string[]> = {
  en: [
    "\\btransferable\\s+to\\b",
    "\\btransferrable\\s+to\\b",
    "\\bapplicable\\s+to\\b",
    "\\banalogous\\s+to\\b",
    "\\bdirectly\\s+relevant\\s+to\\b",
    "\\bskills?\\s+aligned\\s+with\\b",
    "\\bskillset\\s+aligned\\s+with\\b",
    "\\bproven\\s+methodology\\s+applicable\\b",
    "\\bdemonstrated\\s+in\\b[^.\\n]*\\bapplicable\\b",
    "\\bcapabilit(?:y|ies)\\s+to\\s+transfer\\b",
    "\\bequipped\\s+to\\s+transition\\b",
  ],
  fr: [
    "\\btransf[ée]rable[s]?\\s+[àa]\\b",
    "\\bapplicable[s]?\\s+[àa]\\b",
    "\\banalogue[s]?\\s+[àa]\\b",
    "\\bdirectement\\s+pertinent[es]?\\s+pour\\b",
    "\\bm[ée]thodologie\\s+[ée]prouv[ée]e?\\s+applicable\\b",
    "\\bcomp[ée]tences\\s+align[ée]es\\s+sur\\b",
    "\\bcomp[ée]tences\\s+transposables?\\b",
    "\\bexp[ée]rience\\s+transposable\\b",
    "\\ben\\s+transf[ée]rant\\b",
    "\\bd[ée]montr[ée]\\s+dans\\b[^.\\n]*\\bapplicable\\b",
    "\\baptitude\\s+[àa]\\s+transf[ée]rer\\b",
  ],
  de: [
    "\\b[üu]bertragbar\\s+auf\\b",
    "\\banwendbar\\s+auf\\b",
    "\\banalog\\s+zu\\b",
    "\\bdirekt\\s+relevant\\s+f[üu]r\\b",
    "\\bbew[äa]hrte\\s+methodik\\s+anwendbar\\b",
    "\\bf[äa]higkeit\\s+zur?\\s+[üu]bertragung\\b",
  ],
  es: [
    "\\btransferible[s]?\\s+a\\b",
    "\\baplicable[s]?\\s+a\\b",
    "\\ban[áa]logo[s]?\\s+a\\b",
    "\\bdirectamente\\s+relevante[s]?\\s+para\\b",
    "\\bmetodolog[íi]a\\s+probada\\s+aplicable\\b",
    "\\bcapacidad\\s+de\\s+transferir\\b",
  ],
  pt: [
    "\\btransfer[íi]vel\\s+para\\b",
    "\\baplic[áa]vel\\s+a\\b",
    "\\ban[áa]logo\\s+a\\b",
    "\\bdiretamente\\s+relevante\\s+para\\b",
    "\\bmetodologia\\s+comprovada\\s+aplic[áa]vel\\b",
    "\\bcapacidade\\s+de\\s+transferir\\b",
  ],
  it: [
    "\\btrasferibile\\s+a\\b",
    "\\bapplicabile\\s+a\\b",
    "\\banalogo\\s+a\\b",
    "\\bdirettamente\\s+rilevante\\s+per\\b",
    "\\bmetodologia\\s+comprovata\\s+applicabile\\b",
    "\\bcapacit[àa]\\s+di\\s+trasferire\\b",
  ],
  ar: [
    "قابل(?:ة)?\\s+للنقل\\s+إلى",
    "قابل(?:ة)?\\s+للتطبيق\\s+(?:على|في)",
    "مماثل(?:ة)?\\s+ل",
    "ذو\\s+صلة\\s+مباشرة\\s+ب",
    "منهجية\\s+مثبتة\\s+قابلة\\s+للتطبيق",
  ],
};

/** Backwards-compatible defaults (English). */
export const BANNED_PATTERNS_TEMPLATES = BANNED_PATTERNS_BY_LANGUAGE.en;

/** Lookup helpers — fall back to English if language is unknown. */
export function bannedPatternsFor(lang: string | undefined): string[] {
  const code = (lang ?? "en") as LanguageCode;
  return BANNED_PATTERNS_BY_LANGUAGE[code] ?? BANNED_PATTERNS_BY_LANGUAGE.en;
}
export function transferMetaBannedFor(lang: string | undefined): string[] {
  const code = (lang ?? "en") as LanguageCode;
  return TRANSFER_META_BANNED_BY_LANGUAGE[code] ?? TRANSFER_META_BANNED_BY_LANGUAGE.en;
}

/** Human-readable language names for prompt injection. */
export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: "English",
  fr: "French (français)",
  de: "German (Deutsch)",
  es: "Spanish (español)",
  pt: "Portuguese (português)",
  it: "Italian (italiano)",
  ar: "Arabic (العربية)",
};
