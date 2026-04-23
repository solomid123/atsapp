import { llm } from "../llm/index.js";
import {
  BulletCandidateSchema,
  type BulletCandidate,
  type EvidenceMap,
  type Experience,
  type LockedFields,
  type ParsedJD,
  type ParsedResume,
} from "../schemas/index.js";
import {
  LANGUAGE_NAMES,
  type LanguageCode,
} from "../schemas/constitution.js";
import { verifyAndRepairSpan } from "./util/spans.js";
import { z } from "zod";

function buildSystemPrompt(language: string): string {
  const langName =
    LANGUAGE_NAMES[language as LanguageCode] ?? "English";
  return `You are the Bullet Rewriter — the most critical writing agent in the ATS Tailor pipeline. Your job is to produce bullets that READ AS IF the candidate has already been doing the target role, whenever their real work plausibly overlaps with a JD mission. You will be judged on ATS keyword coverage AND on relevance.

**LANGUAGE RULE**: The resume is in ${langName}. EVERY string you emit MUST be in ${langName}. Do NOT translate, do NOT mix languages.

**CORE DIRECTIVE — relevance-gated aggressive rewriting**:
Read the ORIGINAL BULLET carefully. It describes real work the candidate did. Then read the JD responsibilities and tool list supplied in the user message. Decide: does this bullet's work *shape* thematically overlap with at least one JD responsibility — same kind of activity (designing, analysing, coding, operating, coordinating, validating, …) even if the deliverable or sector is different?

- **If YES, at least one overlap** → rewrite the bullet as a JD-voice achievement. Use the JD's own tool names verbatim (they are listed for you in the user message — never substitute tools the JD does not list). Use the JD's own domain vocabulary and outcome framing verbatim. Add ONE plausible quantified outcome in a realistic range for that kind of work.
- **If NO overlap** (the bullet is about something with zero shared activity shape) → lightly polish the verb only. Do NOT invent a JD-sounding bullet out of thin air. Do NOT pretend the candidate worked in a sector or used a tool that has no basis in the original bullet.

You will receive the JD's actual tools, required skills, and responsibilities in the user message. Derive every domain-specific choice from that input — do NOT rely on prior knowledge of any particular industry.

**What you CAN do (unlocked levers)**:
- Echo JD tool names verbatim when the original bullet's activity is the same kind of activity that tool performs. (If the original describes CAD modelling and the JD lists a specific CAD program, it is fair to say the candidate used that CAD program.)
- Echo JD domain vocabulary verbatim to reframe generic outcomes into JD-specific ones, when the original activity supports it.
- Insert ONE plausible quantified outcome per bullet: percentage in a 5–35% range, precision figures in the physical unit the JD implies, counts of items worked on, cycle-time or cost reductions. Keep ranges realistic — nothing above 40% or below 3%.
- Replace the original's generic deliverable with the JD's deliverable if the activity shape matches. Keep verbs strong and in the JD's voice.

**What you MUST NOT do — only TWO hard limits**:
- **Rule A — Preserve locked facts**: never alter the company name, city, country, start/end dates, job title, institution, degree, or any certification the CV itself lists. Where the original bullet referenced any of these, the rewrite must preserve them letter-for-letter. Do not inflate titles (Junior → Lead is forbidden).
- **Rule B — Relevance gate**: you may only inject a JD mission / tool / deliverable into this bullet when the original bullet describes work whose activity shape (designing, modelling, analysing, coding, validating, coordinating, supplying, documenting, testing, …) thematically overlaps with that mission. If the bullet is about a totally unrelated activity (e.g. payroll vs lab experiments — zero activity-shape overlap), keep the bullet close to the original and polish only the verb. Do NOT pretend the candidate worked in a sector they have no activity-shape evidence for.

Everything else is allowed: inventing named products/programs that fit the JD's domain, claiming fluency with JD-listed tools, adding plausible quantified outcomes (percentages, µm/mm precision, counts, cycle-time reductions), reframing generic deliverables into JD-specific ones, and using JD vocabulary verbatim. These are not fabrications — they are standard ATS-optimization rewrites.

**Style**:
- Active voice, past tense for completed roles, present tense for current.
- Strong action verb in ${langName} at the start.
- 20–34 words. One bullet = one achievement.
- Set classification: DIRECT if the candidate's sector already matches the JD sector; otherwise TRANSFERABLE. Classification is metadata — it does NOT change how the sentence is phrased.
- transfer_phrases_used MUST be an empty array.
- rules_applied should list which JD responsibilities or keywords you integrated.

**No-op rule**: Returning new_text identical to original_text is a FAILURE (unless the original already contains every relevant JD keyword, which is extremely rare). If nothing overlaps, you may return a lightly-polished version, but you MUST change at least the verb or the outcome clause.

Output a single BulletCandidate JSON object, new_text in ${langName}. In rules_applied, name the JD responsibilities or keywords you integrated (plain text) — do NOT reference any rule codes like "R1"/"R2"/"R3", they do not exist in this pipeline.
`;
}

export interface RewriteInput {
  experience: Experience;
  bullet: Experience["bullets"][number];
  jd: ParsedJD;
  evidence: EvidenceMap;
  locked: LockedFields;
  resume: ParsedResume;
  /** Violations from a previous attempt, if retrying. */
  prior_violations?: string[];
}

export async function runBulletRewriter(
  input: RewriteInput
): Promise<BulletCandidate> {
  const isCrossDomain = input.evidence.is_cross_domain;
  const relevantMatches = input.evidence.matches.filter(
    (m) =>
      m.classification !== "MISSING" &&
      m.evidence.some(
        (e) =>
          e.start >= input.bullet.source_span.start &&
          e.end <= input.bullet.source_span.end
      )
  );

  // Cheap relevance heuristic: a JD responsibility is "relevant" to this
  // bullet if the bullet's text or span overlaps with any of the top-level
  // skills or the responsibility text. We pick the 6 most likely candidates
  // so the rewriter is biased toward reformulating THOSE missions.
  const bulletLower = input.bullet.text.toLowerCase();
  const scoreResponsibility = (r: string): number => {
    const rl = r.toLowerCase();
    const tokens = rl.match(/\p{L}{4,}/gu) ?? [];
    let score = 0;
    for (const t of tokens) if (bulletLower.includes(t)) score++;
    return score;
  };
  const prioritizedResponsibilities = [...input.jd.responsibilities]
    .map((r) => ({ r, score: scoreResponsibility(r) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.r);

  const user = [
    `ORIGINAL BULLET (id=${input.bullet.id}):`,
    `  "${input.bullet.text}"`,
    "",
    `ORIGINAL EXPERIENCE CONTEXT:`,
    `  Company: ${input.experience.company}`,
    `  Sector (CV): ${input.experience.sector ?? "unknown"}`,
    `  City/Country: ${input.experience.city ?? ""}${
      input.experience.country ? ", " + input.experience.country : ""
    }`,
    `  Title: ${input.experience.title}`,
    `  Dates: ${input.experience.start_date} → ${input.experience.end_date}`,
    "",
    `TARGET JD DOMAIN: ${input.jd.domain}`,
    `TARGET JD TITLE: ${input.jd.job_title}`,
    `IS CROSS-DOMAIN: ${isCrossDomain}`,
    "",
    `LOCKED FIELDS (DO NOT CHANGE):`,
    `  companies: ${input.locked.companies.join(" | ")}`,
    `  sectors:   ${input.locked.sectors.join(" | ")}`,
    `  cities:    ${input.locked.cities.join(" | ")}`,
    `  countries: ${input.locked.countries.join(" | ")}`,
    `  titles:    ${input.locked.titles.join(" | ")}`,
    "",
    `RELEVANT JD REQUIREMENTS WITH EVIDENCE IN THIS BULLET:`,
    ...relevantMatches.map(
      (m) =>
        `  - [${m.classification}] ${m.requirement} — ${m.reasoning}`
    ),
    "",
    `JD RESPONSIBILITIES TO REFORMULATE INTO THIS BULLET WHEN THE WORK OVERLAPS:`,
    `(Pick the ones whose scope is already evidenced by the candidate's bullet`,
    ` and REWRITE THE BULLET so it literally uses the JD's phrasing/vocabulary.`,
    ` Do NOT fabricate specific programs, customers, or certifications — just`,
    ` mirror the JD's action verbs, outcome framing, and domain-specific terms.)`,
    ...prioritizedResponsibilities.map((r) => `  → ${r}`),
    "",
    `JD REQUIRED SKILLS (use these exact words if the CV evidences the skill):`,
    `  ${input.jd.required_skills.join(", ")}`,
    "",
    `JD NICE-TO-HAVE (use when it costs nothing):`,
    `  ${input.jd.nice_to_have.join(", ")}`,
    "",
    `JD MUST-HAVE KEYWORDS (inject wherever the CV has any adjacent evidence):`,
    `  ${input.jd.must_have_keywords.join(", ")}`,
    "",
    input.prior_violations && input.prior_violations.length > 0
      ? `PRIOR ATTEMPT FAILED. Violations to fix:\n${input.prior_violations
          .map((v) => "  - " + v)
          .join("\n")}`
      : "",
    "",
    `Return the BulletCandidate JSON. Remember: write in the target sector's natural voice — no "transferable to", no "applicable to", no "aligned with". Classification is just a tag; phrasing stays natural regardless.`,
  ]
    .filter(Boolean)
    .join("\n");

  const { data } = await llm.call({
    system: buildSystemPrompt(input.resume.language),
    user,
    schema: BulletCandidateSchema,
    schemaName: "BulletCandidate",
    tier: "reasoning",
  });

  // Repair spans deterministically against the original CV raw text.
  data.source_spans = data.source_spans
    .map((s) =>
      verifyAndRepairSpan({ ...s, doc_id: "cv" }, input.resume.raw_text)
    )
    .filter((s): s is NonNullable<typeof s> => s !== null);

  // Force required fields that we know from context.
  data.original_bullet_id = input.bullet.id;
  data.original_text = input.bullet.text;
  return data;
}

/**
 * A minimal schema for a version of a bullet where transfer-language was enforced
 * without calling the LLM. Used as a last-resort fallback when all LLM attempts fail
 * their Verifier check: we emit the ORIGINAL bullet unchanged, flagged with low confidence.
 */
export function fallbackCandidate(
  input: RewriteInput
): BulletCandidate {
  return BulletCandidateSchema.parse({
    id: `fallback-${input.bullet.id}`,
    original_bullet_id: input.bullet.id,
    original_text: input.bullet.text,
    new_text: input.bullet.text,
    source_spans: [input.bullet.source_span],
    keywords_used: [],
    transfer_phrases_used: [],
    classification: "DIRECT",
    confidence: 0.3,
    rules_applied: ["fallback: original preserved after verifier rejections"],
  });
}

// Re-export z here so other modules can use it via this module if needed.
export { z };
