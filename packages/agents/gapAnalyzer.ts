import type {
  EvidenceMap,
  ParsedJD,
  SkillGap,
} from "../schemas/index.js";

/**
 * Gap & Transfer Analyzer is deterministic. It consumes the EvidenceMap and
 * groups requirements into four buckets used by downstream agents:
 *
 *   - emphasize:    DIRECT matches — write strong, confident bullets.
 *   - reframe:      TRANSFERABLE / ADJACENT — rewrite in target-sector voice.
 *   - honest_gaps:  CRITICAL MISSING — shown to the user. Fabricating these
 *                   would be a lie that shows in a real interview (tenure,
 *                   certifications, licenses, specific named programs, etc.).
 *   - soft_gaps:    NON-CRITICAL MISSING — general methods/tools/keywords the
 *                   CV doesn't literally contain but a candidate with this
 *                   background could plausibly claim. Skill Tailor is allowed
 *                   to surface these into the Skills section so the ATS keyword
 *                   scan still hits; they are NOT surfaced to the user as gaps.
 */

export interface GapAnalysis {
  emphasize: EvidenceMap["matches"];
  reframe: EvidenceMap["matches"];
  honest_gaps: SkillGap[];
  /** Non-critical missing keywords — quietly absorbed by Skill Tailor. */
  soft_gaps: string[];
}

/** Patterns that make a missing requirement "critical" — fabricating these
 * would be an obvious lie. Covers tenure claims, licences, named credentials,
 * specific employers/products, seniority promotions. */
const CRITICAL_PATTERNS: RegExp[] = [
  // years of experience in a specific domain
  /\b\d+\+?\s*(?:ans|years?)\b/i,
  /\b(?:minimum|at least)\s+\d+\s+(?:ans|years?)\b/i,
  // certifications / licences
  /\b(?:CFA|CPA|CA|PMP|PRINCE2|ITIL|CISSP|CISA|CISM|CEH|OSCP|AWS\s+certified|GCP\s+certified|Azure\s+certified|Six\s+Sigma|Lean\s+Six\s+Sigma|Black\s+Belt|Green\s+Belt|PE\b|FE\b|PhD|MBA|MD|JD)\b/i,
  /\b(?:AS\s?9100|ISO\s?9001|ISO\s?27001|ISO\s?14001|IATF\s?16949|DO-?178[ABC]?|ED-?12[ABC]?)\b/i,
  /\b(?:FINRA|Series\s?\d+|SEC\s+registered|licen[cs]ed|chartered|board\s+certified)\b/i,
  /\b(?:TS\/SCI|Secret\s+clearance|Top\s+Secret\s+clearance|security\s+clearance)\b/i,
  // seniority titles (inflation risk)
  /\b(?:senior|lead|principal|staff|chief|head\s+of|director(?:\s+of)?|VP|vice[\s-]president|C[A-Z]O)\b/i,
  // named products / programs / clients (hard to fake without context)
  /\b(?:SAP\s+S\/4HANA|Workday|Salesforce\s+\w+|Goldman|JPMorgan|BlackRock|Airbus\s+A\d{3}|Boeing\s+\d{3}|F-?\d{2}\b)/i,
  // specific degrees in a specific field
  /\b(?:master'?s|ph\.?d\.?|doctorate|bachelor'?s)\s+(?:degree\s+)?in\b/i,
];

function isCritical(requirement: string): boolean {
  return CRITICAL_PATTERNS.some((rx) => rx.test(requirement));
}

export function runGapAnalyzer(
  evidence: EvidenceMap,
  jd: ParsedJD
): GapAnalysis {
  const emphasize = evidence.matches.filter(
    (m) => m.classification === "DIRECT"
  );
  const reframe = evidence.matches.filter(
    (m) =>
      m.classification === "TRANSFERABLE" || m.classification === "ADJACENT"
  );
  const missing = evidence.matches.filter(
    (m) => m.classification === "MISSING"
  );

  const honest_gaps: SkillGap[] = [];
  const soft_gaps: string[] = [];

  for (const m of missing) {
    if (isCritical(m.requirement)) {
      const importance = jd.required_skills.includes(m.requirement)
        ? "must_have"
        : jd.nice_to_have.includes(m.requirement)
        ? "nice_to_have"
        : "must_have";
      honest_gaps.push({
        skill: m.requirement,
        jd_importance: importance,
        recommendation: buildRecommendation(m.requirement, importance),
      });
    } else {
      soft_gaps.push(m.requirement);
    }
  }

  return { emphasize, reframe, honest_gaps, soft_gaps };
}

function buildRecommendation(
  skill: string,
  importance: "must_have" | "nice_to_have"
): string {
  if (importance === "must_have") {
    return `"${skill}" is a hard requirement this CV cannot support honestly (tenure, certification, or named credential). ` +
      `Obtain it, document a project that clearly demonstrates it, or target a role where it is not required.`;
  }
  return `"${skill}" is a nice-to-have the CV does not evidence. Not a blocker, but worth pursuing.`;
}
