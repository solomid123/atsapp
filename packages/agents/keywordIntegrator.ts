import type {
  BulletCandidate,
  ParsedJD,
  SkillGap,
} from "../schemas/index.js";

/**
 * Keyword Integrator runs AFTER bullet rewriting and skill tailoring. It:
 *
 *   1. Audits which must-have keywords made it into the final output (bullets
 *      OR the tailored skills section — both are scanned by real ATSs).
 *   2. Surfaces as skill gaps ONLY those critical requirements the Gap Analyzer
 *      already flagged as unfabricable (tenure, certifications, specific
 *      employer/product). Soft / adjacent keywords that the Skill Tailor
 *      absorbed into the Skills section count as covered here — that is the
 *      entire point of the split.
 *
 * This is deterministic by design.
 */

export interface KeywordAudit {
  covered: string[];
  missing: SkillGap[];
  coverage_ratio: number;
}

export function runKeywordIntegrator(
  jd: ParsedJD,
  bullets: BulletCandidate[],
  existingGaps: SkillGap[],
  tailoredSkillNames: string[] = []
): KeywordAudit {
  const bulletsText = bullets.map((b) => b.new_text).join(" ").toLowerCase();
  const skillsText = tailoredSkillNames.join(" ").toLowerCase();
  const haystack = bulletsText + " \n " + skillsText;
  const criticalSkills = new Set(existingGaps.map((g) => g.skill.toLowerCase()));

  const covered: string[] = [];
  for (const kw of jd.must_have_keywords) {
    const lower = kw.toLowerCase();
    if (haystack.includes(lower)) covered.push(kw);
  }

  // Denominator = every must-have keyword except ones that the gap analyzer
  // flagged as CRITICAL — those genuinely cannot be supported, so they do not
  // punish coverage.
  const considered = jd.must_have_keywords.filter(
    (kw) => !criticalSkills.has(kw.toLowerCase())
  );
  const coveredInConsidered = covered.filter(
    (kw) => !criticalSkills.has(kw.toLowerCase())
  );
  const coverage_ratio =
    considered.length === 0
      ? 1
      : coveredInConsidered.length / considered.length;

  return {
    covered,
    missing: existingGaps, // critical gaps only, already filtered upstream
    coverage_ratio,
  };
}
