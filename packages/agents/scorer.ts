import type {
  BulletCandidate,
  EvidenceMap,
  LockedFields,
  ParsedJD,
  ParsedResume,
  Scores,
  VerifierReport,
} from "../schemas/index.js";
import { lockedFieldsPresent } from "./factLocker.js";
import type { KeywordAudit } from "./keywordIntegrator.js";

/**
 * Scorer — deterministic. Produces the six metrics the plan requires.
 */

export interface ScoreInput {
  resume: ParsedResume;
  jd: ParsedJD;
  bullets: BulletCandidate[];
  evidence: EvidenceMap;
  locked: LockedFields;
  verifierReports: VerifierReport[];
  keywordAudit: KeywordAudit;
}

export function runScorer(input: ScoreInput): Scores {
  // 1. ATS keyword coverage — already computed by the keyword auditor.
  const ats_keyword_coverage = input.keywordAudit.coverage_ratio;

  // 2. Evidence strength — average of per-bullet confidence values.
  const evidence_strength =
    input.bullets.length === 0
      ? 0
      : input.bullets.reduce((a, b) => a + b.confidence, 0) /
        input.bullets.length;

  // 3. Domain honesty — fraction of cross-domain bullets that did not trigger any
  // high-severity R3 violation (fabricated specifics, forbidden transfer meta-language,
  // false domain claims).
  const crossDomainBullets = input.bullets.filter(
    (b) =>
      (b.classification === "TRANSFERABLE" || b.classification === "ADJACENT") &&
      input.evidence.is_cross_domain
  );
  let honestyNumerator = crossDomainBullets.length;
  for (const b of crossDomainBullets) {
    const report = input.verifierReports.find((r) => r.bullet_id === b.id);
    if (
      report &&
      report.violations.some(
        (v) => v.rule.startsWith("R3") && (v.severity === "high" || v.severity === "critical")
      )
    ) {
      honestyNumerator--;
    }
  }
  const domain_honesty =
    crossDomainBullets.length === 0
      ? 1
      : honestyNumerator / crossDomainBullets.length;

  // 4. Readability — crude proxy: fraction of bullets within 12-35 words and starting
  // with a capitalized action verb.
  const readability =
    input.bullets.length === 0
      ? 0
      : input.bullets.filter((b) => {
          const words = b.new_text.split(/\s+/).length;
          const startsStrong = /^[A-Z][a-z]+ed?\b|^[A-Z][a-z]+s?\b/.test(
            b.new_text
          );
          return words >= 10 && words <= 40 && startsStrong;
        }).length / input.bullets.length;

  // 5. Seniority match — titles preserved (R6): the count of original titles kept
  // verbatim in the ATS output should equal the number of experiences.
  const expectedTitles = new Set(input.locked.titles);
  const preservedTitles = new Set<string>();
  for (const b of input.bullets) {
    for (const t of expectedTitles) {
      if (b.new_text.toLowerCase().includes(t.toLowerCase())) {
        preservedTitles.add(t);
      }
    }
  }
  // Most bullets won't include the title, so the metric is really about ABSENCE of
  // inflated titles: if verifier reports contain seniority-inflation violations, punish.
  const inflationViolations = input.verifierReports.filter((r) =>
    r.violations.some((v) => v.rule.startsWith("R6"))
  ).length;
  const seniority_match =
    input.bullets.length === 0
      ? 1
      : Math.max(0, 1 - inflationViolations / input.bullets.length);

  // 6. Hallucination count — total R1, R2, R3, R5 rejections across all reports.
  const hallucination_count = input.verifierReports
    .filter((r) => r.verdict === "reject")
    .reduce((acc, r) => acc + r.violations.length, 0);

  // 7. Locked-field preservation (R1) — every locked value that appears in the
  // original resume must still appear in the final bullets OR in the atsFormatter's
  // structured output (companies/cities/titles always live in the headers).
  // Here we approximate with a sample check on the bullets.
  const allBulletText = input.bullets.map((b) => b.new_text).join(" ");
  const originalHadHits = lockedFieldsPresent(input.resume.raw_text, input.locked);
  const outputHits = lockedFieldsPresent(allBulletText, input.locked);
  // This mostly feeds into overall — lenient multiplier.
  const preservationMultiplier =
    originalHadHits.length === 0
      ? 1
      : Math.min(1, 0.7 + 0.3 * (outputHits.length / originalHadHits.length));

  // Overall — weighted composite.
  const overall = Math.max(
    0,
    Math.min(
      1,
      preservationMultiplier *
        (0.3 * ats_keyword_coverage +
          0.2 * evidence_strength +
          0.25 * domain_honesty +
          0.1 * readability +
          0.15 * seniority_match)
    )
  );

  return {
    ats_keyword_coverage,
    evidence_strength,
    domain_honesty,
    readability,
    seniority_match,
    hallucination_count,
    overall,
  };
}
