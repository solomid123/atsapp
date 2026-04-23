import { z } from "zod";

export * from "./constitution.js";

/* ============================================================================
 * Primitives
 * ========================================================================== */

export const SourceSpanSchema = z.object({
  doc_id: z.string().describe("Identifier for the source document (e.g. 'cv')."),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string().describe("The exact substring from the source document."),
});
export type SourceSpan = z.infer<typeof SourceSpanSchema>;

export const ClassificationSchema = z.enum([
  "DIRECT",
  "TRANSFERABLE",
  "ADJACENT",
  "MISSING",
]);
export type Classification = z.infer<typeof ClassificationSchema>;

/* ============================================================================
 * Resume parsing
 * ========================================================================== */

export const ExperienceSchema = z.object({
  id: z.string(),
  company: z.string(),
  sector: z.string().optional().describe("Industry / sector of the company."),
  city: z.string().optional(),
  country: z.string().optional(),
  title: z.string(),
  start_date: z.string().describe("ISO month-year e.g. 2020-03"),
  end_date: z
    .string()
    .describe("ISO month-year or the literal 'present'"),
  bullets: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      source_span: SourceSpanSchema,
    })
  ),
  source_span: SourceSpanSchema,
});
export type Experience = z.infer<typeof ExperienceSchema>;

export const EducationSchema = z.object({
  id: z.string(),
  institution: z.string(),
  degree: z.string(),
  field: z.string().optional(),
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  source_span: SourceSpanSchema,
});
export type Education = z.infer<typeof EducationSchema>;

export const SkillSchema = z.object({
  name: z.string(),
  category: z
    .enum(["technical", "soft", "tool", "language", "certification", "other"])
    .default("other"),
  source_span: SourceSpanSchema.optional(),
});
export type Skill = z.infer<typeof SkillSchema>;

export const ParsedResumeSchema = z.object({
  raw_text: z.string(),
  /** ISO-639-1 language code of the CV (e.g. "en", "fr", "de"). Output MUST match. */
  language: z.string().default("en"),
  contact: z.object({
    name: z.string().optional(),
    /** Short one-line role/title shown directly under the name (e.g.
     *  "Ingénieur Mécanique"). Distinct from `summary`, which is the
     *  full professional profile paragraph. */
    headline: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    website: z.string().optional(),
  }),
  summary: z.string().optional(),
  experiences: z.array(ExperienceSchema),
  education: z.array(EducationSchema),
  skills: z.array(SkillSchema),
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().optional(),
        source_span: SourceSpanSchema,
      })
    )
    .default([]),
  certifications: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        source_span: SourceSpanSchema,
      })
    )
    .default([]),
});
export type ParsedResume = z.infer<typeof ParsedResumeSchema>;

/* ============================================================================
 * JD parsing
 * ========================================================================== */

export const ParsedJDSchema = z.object({
  raw_text: z.string(),
  job_title: z.string(),
  company: z.string().optional(),
  location: z.string().optional(),
  domain: z
    .string()
    .describe("Primary industry/sector of the target role, e.g. 'automotive'."),
  seniority: z.enum(["intern", "junior", "mid", "senior", "lead", "director"]),
  required_skills: z.array(z.string()),
  nice_to_have: z.array(z.string()),
  responsibilities: z.array(z.string()),
  must_have_keywords: z
    .array(z.string())
    .describe("Exact keywords that ATS systems likely key on."),
  culture_signals: z.array(z.string()).default([]),
});
export type ParsedJD = z.infer<typeof ParsedJDSchema>;

/* ============================================================================
 * Fact locker (R1)
 * ========================================================================== */

export const LockedFieldsSchema = z.object({
  companies: z.array(z.string()),
  sectors: z.array(z.string()),
  cities: z.array(z.string()),
  countries: z.array(z.string()),
  dates: z.array(z.string()),
  titles: z.array(z.string()),
  degrees: z.array(z.string()),
  institutions: z.array(z.string()),
  certifications: z.array(z.string()),
  named_projects: z.array(z.string()),
  named_tools: z.array(z.string()),
});
export type LockedFields = z.infer<typeof LockedFieldsSchema>;

/* ============================================================================
 * Evidence mapping
 * ========================================================================== */

export const RequirementMatchSchema = z.object({
  requirement: z.string(),
  kind: z.enum(["skill", "responsibility", "keyword"]),
  classification: ClassificationSchema,
  evidence: z.array(SourceSpanSchema),
  reasoning: z.string(),
});
export type RequirementMatch = z.infer<typeof RequirementMatchSchema>;

export const EvidenceMapSchema = z.object({
  matches: z.array(RequirementMatchSchema),
  cv_sector: z.string(),
  jd_sector: z.string(),
  is_cross_domain: z.boolean(),
});
export type EvidenceMap = z.infer<typeof EvidenceMapSchema>;

/* ============================================================================
 * Bullet generation
 * ========================================================================== */

export const BulletCandidateSchema = z.object({
  id: z.string(),
  original_bullet_id: z.string(),
  original_text: z.string(),
  new_text: z.string(),
  source_spans: z.array(SourceSpanSchema).min(1),
  keywords_used: z.array(z.string()),
  transfer_phrases_used: z.array(z.string()),
  classification: ClassificationSchema,
  confidence: z.number().min(0).max(1),
  rules_applied: z.array(z.string()),
});
export type BulletCandidate = z.infer<typeof BulletCandidateSchema>;

/* ============================================================================
 * Verifier (adversarial)
 * ========================================================================== */

/**
 * The pipeline has exactly two rules. The verifier MUST emit one of these
 * two names when reporting a violation. Constraining this at the schema
 * level prevents the LLM from hallucinating legacy R1-R7 rule codes from
 * its training data.
 */
export const RuleNameSchema = z.enum(["LOCKED_FACTS", "RELEVANCE"]);
export type RuleName = z.infer<typeof RuleNameSchema>;

/**
 * Legacy R1-R7 → new-two-rule mapping. Older model snapshots may still emit
 * rule codes like "R3" from their training data. This preprocessor coerces
 * any such output to the closest semantic match in the new regime, so the
 * LLM never wastes retries on a validation failure driven purely by legacy
 * naming. Unknown strings default to LOCKED_FACTS (the more conservative of
 * the two rules).
 */
const LEGACY_RULE_MAP: Record<string, RuleName> = {
  R1: "LOCKED_FACTS",
  R2: "RELEVANCE",
  R3: "RELEVANCE",
  R4: "RELEVANCE",
  R5: "LOCKED_FACTS",
  R6: "LOCKED_FACTS",
  R7: "RELEVANCE",
  LOCKED_FACTS: "LOCKED_FACTS",
  RELEVANCE: "RELEVANCE",
};

const normalizeRuleName = (v: unknown): RuleName => {
  if (typeof v !== "string") return "LOCKED_FACTS";
  const up = v.trim().toUpperCase();
  if (up in LEGACY_RULE_MAP) return LEGACY_RULE_MAP[up];
  // Partial match — "R3 violation" → R3 → RELEVANCE
  const m = up.match(/\bR([1-7])\b/);
  if (m) {
    const key = `R${m[1]}`;
    if (key in LEGACY_RULE_MAP) return LEGACY_RULE_MAP[key];
  }
  return "LOCKED_FACTS";
};

export const RuleViolationSchema = z.object({
  rule: z.preprocess(normalizeRuleName, RuleNameSchema),
  severity: z.enum(["low", "medium", "high", "critical"]),
  offending_text: z.string(),
  explanation: z.string(),
});
export type RuleViolation = z.infer<typeof RuleViolationSchema>;

export const VerifierReportSchema = z.object({
  bullet_id: z.string(),
  verdict: z.enum(["pass", "flag", "reject"]),
  violations: z.array(RuleViolationSchema),
  unsupported_claims: z.array(z.string()),
  supported_claims: z.array(z.string()),
  reasoning: z.string(),
});
export type VerifierReport = z.infer<typeof VerifierReportSchema>;

/* ============================================================================
 * Final result
 * ========================================================================== */

export const SkillGapSchema = z.object({
  skill: z.string(),
  jd_importance: z.enum(["must_have", "nice_to_have"]),
  recommendation: z.string(),
});
export type SkillGap = z.infer<typeof SkillGapSchema>;

export const ScoresSchema = z.object({
  ats_keyword_coverage: z.number().min(0).max(1),
  evidence_strength: z.number().min(0).max(1),
  domain_honesty: z.number().min(0).max(1),
  readability: z.number().min(0).max(1),
  seniority_match: z.number().min(0).max(1),
  hallucination_count: z.number().int().nonnegative(),
  overall: z.number().min(0).max(1),
});
export type Scores = z.infer<typeof ScoresSchema>;

export const AuditEntrySchema = z.object({
  timestamp: z.string(),
  agent: z.string(),
  event: z.string(),
  detail: z.string().optional(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const TailorResultSchema = z.object({
  final_bullets: z.array(BulletCandidateSchema),
  rejected_bullets: z.array(
    z.object({
      candidate: BulletCandidateSchema,
      report: VerifierReportSchema,
    })
  ),
  skill_gaps: z.array(SkillGapSchema),
  locked_fields: LockedFieldsSchema,
  evidence_map: EvidenceMapSchema,
  scores: ScoresSchema,
  audit_log: z.array(AuditEntrySchema),
  ats_text: z.string(),
  visual_html: z.string(),
  /** Resume after skill tailoring — kept so the server can re-render with a different template without re-running the pipeline. */
  tailored_resume: ParsedResumeSchema.optional(),
  /** Parsed JD — kept so the templates can embed an ATS keyword echo block
   *  (job title + hard skills + section aliases) on re-render. */
  jd: ParsedJDSchema.optional(),
});
export type TailorResult = z.infer<typeof TailorResultSchema>;

/* ============================================================================
 * Pipeline events (for SSE streaming)
 * ========================================================================== */

export type PipelineEvent =
  | { type: "agent_start"; agent: string; timestamp: string }
  | {
      type: "agent_complete";
      agent: string;
      timestamp: string;
      summary: string;
    }
  | {
      type: "agent_error";
      agent: string;
      timestamp: string;
      error: string;
    }
  | {
      type: "bullet_generated";
      agent: string;
      bullet: BulletCandidate;
    }
  | {
      type: "verifier_report";
      agent: string;
      report: VerifierReport;
    }
  | { type: "progress"; completed: number; total: number; weighted: number }
  | { type: "pipeline_complete"; result: TailorResult };
