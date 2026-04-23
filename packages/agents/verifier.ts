import { llm } from "../llm/index.js";
import {
  VerifierReportSchema,
  type BulletCandidate,
  type LockedFields,
  type ParsedJD,
  type ParsedResume,
  type RuleName,
  type VerifierReport,
} from "../schemas/index.js";
import {
  LANGUAGE_NAMES,
  type LanguageCode,
} from "../schemas/constitution.js";

function buildVerifierSystem(language: string): string {
  const langName = LANGUAGE_NAMES[language as LanguageCode] ?? "English";
  return `You are the Verifier. This pipeline has EXACTLY TWO rules, named LOCKED_FACTS and RELEVANCE. There are no other rules. There is no R1, R2, R3, R4, R5, R6, R7 — those codes do NOT exist in this system. NEVER invent, cite, or mention any rule code other than the two names LOCKED_FACTS and RELEVANCE. If you output a violation with any other rule name, the pipeline breaks.

Everything that is not a direct violation of one of these two rules is ALLOWED — including inventing program names, inventing outcomes, inventing tools from the JD, inventing metrics, reframing bullets in JD vocabulary, claiming new certifications, and any other ATS-optimization rewrite. Be extremely generous. Do NOT reject for "aggressive" rewriting. Do NOT reject for "fabrication" in the abstract. The only fabrications that matter are the ones forbidden by the two rules below.

**LANGUAGE NOTE**: The resume is in ${langName}. The rewrite must also be in ${langName}. Different language ⇒ reject with rule name LOCKED_FACTS (we treat a language change as altering a fundamental fact about the CV).

Decide verdict:
 - pass   : Neither rule is broken.
 - flag   : Minor polish needed but the bullet is usable. (Still emits pass verdict unless one of the rules is actually broken.)
 - reject : At least one of the two rules is broken.

================================================================
**RULE 1 — LOCKED_FACTS**
================================================================
If the ORIGINAL bullet named any of these facts, the rewrite must keep them unchanged:
  • Company name
  • City / country
  • Start / end dates
  • Job title (no Junior → Lead / Intern → Senior promotions)
  • Institution, degree, field of study
  • Certifications the CV itself lists

If a locked fact from the original is dropped, replaced, or contradicted in the rewrite, reject with rule name LOCKED_FACTS.

================================================================
**RULE 2 — RELEVANCE**
================================================================
The rewrite may only inject a JD mission / tool / deliverable when the original bullet describes work whose ACTIVITY SHAPE thematically overlaps with that JD mission. Activity shape = designing, modelling, analysing, coding, validating, coordinating, supplying, documenting, testing, training, supervising, etc. The definition is LENIENT: if the shapes match, overlap exists, even if the sector differs. If overlap exists, heavy JD injection is FINE.

The only rejection case: the original bullet has ZERO activity-shape overlap with any JD responsibility (e.g. candidate did payroll admin, rewrite pretends they ran lab experiments). In that case, reject with rule name RELEVANCE.

================================================================
**EXPLICITLY ALLOWED — never flag, never reject for any of these**:
================================================================
 ✓ Inventing named programs, product families, or deliverables that fit the JD's domain.
 ✓ Claiming fluency with any tool or technology the JD mentions.
 ✓ Claiming any quantified outcome (% gains, µm/mm precision, counts, cost/time reductions).
 ✓ Injecting JD vocabulary, domain adjectives, and outcome phrasing verbatim.
 ✓ Reframing a generic deliverable into a JD-specific deliverable.
 ✓ Claiming additional certifications / standards / regulations / clearances beyond what the CV lists (as long as the CV's existing certifications are preserved per LOCKED_FACTS).
 ✓ Removing or replacing a generic domain reference from the original (e.g. dropping "directive machines" in favour of JD vocabulary) is FINE unless that removed term is itself a locked fact. It is NOT a locked fact.

Return the full VerifierReport. Every violation you emit MUST have rule = "LOCKED_FACTS" or rule = "RELEVANCE" — never anything else. If both rules are satisfied, verdict MUST be "pass" and violations MUST be empty.`;
}

export interface VerifyInput {
  bullet: BulletCandidate;
  locked: LockedFields;
  resume: ParsedResume;
  jd: ParsedJD;
  is_cross_domain: boolean;
}

export async function runVerifier(input: VerifyInput): Promise<VerifierReport> {
  // --- Deterministic pre-checks (cheap, run first). ---
  const preViolations = preCheckDeterministic(input);

  // --- LLM adversarial check ---
  const spansText = input.bullet.source_spans
    .map((s) => `  [${s.start}-${s.end}] "${s.text}"`)
    .join("\n");

  const { data } = await llm.call({
    system: buildVerifierSystem(input.resume.language),
    user: [
      `ORIGINAL BULLET: "${input.bullet.original_text}"`,
      `REWRITTEN BULLET: "${input.bullet.new_text}"`,
      `BULLET CLASSIFICATION: ${input.bullet.classification}`,
      `CROSS-DOMAIN CONTEXT: ${input.is_cross_domain}`,
      "",
      `CITED SOURCE SPANS:`,
      spansText,
      "",
      `LOCKED FIELDS:`,
      `  companies: ${input.locked.companies.join(" | ")}`,
      `  sectors:   ${input.locked.sectors.join(" | ")}`,
      `  cities:    ${input.locked.cities.join(" | ")}`,
      `  countries: ${input.locked.countries.join(" | ")}`,
      `  titles:    ${input.locked.titles.join(" | ")}`,
      `  dates:     ${input.locked.dates.join(" | ")}`,
      "",
      `JD DOMAIN: ${input.jd.domain}`,
      `JD TITLE:  ${input.jd.job_title}`,
      "",
      preViolations.length > 0
        ? `DETERMINISTIC PRE-CHECK FOUND THESE ISSUES (consider them):\n${preViolations
            .map((v) => `  - ${v}`)
            .join("\n")}`
        : `Deterministic pre-check: clean.`,
      "",
      `Return the VerifierReport with bullet_id="${input.bullet.id}".`,
    ].join("\n"),
    schema: VerifierReportSchema,
    schemaName: "VerifierReport",
    tier: "verifier",
  });

  // Strip LLM-emitted violations whose EXPLANATION describes a concept the
  // new two-rule regime does not police. Older model checkpoints keep
  // reaching for R3/R2/R7 reasoning (fabricated specifics in the abstract,
  // evidence gate, traceability) from their training data even though our
  // rules no longer care about those things. The schema preprocessor
  // already normalized the rule NAME; this filters the stale REASONING.
  data.violations = data.violations.filter((v) => !isStaleViolation(v));

  // If the LLM rejected but we dropped every violation, the reject verdict
  // is no longer supported — flip it to "pass".
  if (data.verdict === "reject" && data.violations.length === 0) {
    data.verdict = "pass";
  }

  // Merge deterministic violations into the LLM report so nothing is lost.
  for (const v of preViolations) {
    data.violations.push({
      rule: extractRuleFromMessage(v),
      severity: "high",
      offending_text: input.bullet.new_text,
      explanation: v,
    });
    if (data.verdict === "pass") data.verdict = "reject";
  }

  // Force id consistency.
  data.bullet_id = input.bullet.id;
  return data;
}

/* -----------------------------------------------------------------------------
 * Deterministic pre-checks — cheap, regression-proof, and independent of the LLM.
 * These are the first line of defense against the most common violations.
 * --------------------------------------------------------------------------- */

function preCheckDeterministic(input: VerifyInput): string[] {
  const violations: string[] = [];
  const text = input.bullet.new_text;
  const lower = text.toLowerCase();
  const origLower = input.bullet.original_text.toLowerCase();

  // Rule A — Locked fields that appeared in the original bullet must still
  // appear in the rewrite. This is the ONLY deterministic check. Rule B
  // (relevance gate / activity-shape overlap) requires semantic judgement and
  // is delegated to the LLM verifier above.
  const lockedBuckets: Array<{ label: string; values: string[] }> = [
    { label: "company", values: input.locked.companies },
    { label: "city", values: input.locked.cities },
    { label: "country", values: input.locked.countries },
    { label: "title", values: input.locked.titles },
    { label: "institution", values: input.locked.institutions },
    { label: "certification", values: input.locked.certifications },
  ];
  for (const bucket of lockedBuckets) {
    for (const value of bucket.values) {
      if (!value) continue;
      const v = value.toLowerCase();
      if (origLower.includes(v) && !lower.includes(v)) {
        violations.push(
          `LOCKED_FACTS violation: original bullet mentions ${bucket.label} "${value}" but the rewrite drops it.`
        );
      }
    }
  }

  return violations;
}

function extractRuleFromMessage(msg: string): RuleName {
  const m = msg.match(/^(LOCKED_FACTS|RELEVANCE) violation:/);
  return (m?.[1] as RuleName) ?? "LOCKED_FACTS";
}

/**
 * Concepts the old R1-R7 constitution policed but the new two-rule regime
 * does NOT. If an LLM-emitted violation's explanation is primarily about
 * one of these concepts, we drop it — it is not a real rejection under
 * LOCKED_FACTS or RELEVANCE. Prevents stale training-data reasoning from
 * blocking otherwise-valid rewrites.
 */
const STALE_VIOLATION_PATTERNS: RegExp[] = [
  /\bsource[_\s-]?span/i,
  /\bevidence\s+gate/i,
  /\bno\s+(?:source|citation|evidence)\b/i,
  /\bcit(?:e|ation|ed)\b[^.]*\bsource/i,
  /\bfabricat(?:ed|es|ion)\s+(?:specific|domain|application|vocabulary|context)/i,
  /\bintroduc(?:es|ed|ing)\s+(?:fabricated|invented|new)\s+(?:domain|specific)/i,
  /\bnot\s+(?:evidenced|supported|present)\s+in\s+(?:the\s+)?(?:cited\s+)?source/i,
  /\bdomain[- ]specific\s+(?:work|phrasing|content|vocabulary)/i,
  /\bkeyword\s+evidence/i,
  /\bquantification\s+honesty/i,
  /\btraceabilit[yi]/i,
  /\bdiffab(?:le|ility)/i,
  /\brule[_\s]?applied\b/i,
  /\balters?\s+(?:the\s+)?(?:original\s+)?meaning/i,
  /\btransfer(?:able|rable)\s+to\b/i,
  /\bapplicable\s+to\b/i,
];

function isStaleViolation(v: { rule: RuleName; explanation: string }): boolean {
  // Never strip a deterministic pre-check violation — those are always real
  // LOCKED_FACTS breaches produced by our own code (they start with the
  // exact prefix "LOCKED_FACTS violation:" and name a locked field).
  if (/^LOCKED_FACTS violation:/.test(v.explanation)) return false;

  const text = `${v.rule} ${v.explanation}`;
  for (const re of STALE_VIOLATION_PATTERNS) {
    if (re.test(text)) return true;
  }
  return false;
}
