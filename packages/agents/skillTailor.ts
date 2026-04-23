import { llm } from "../llm/index.js";
import type {
  EvidenceMap,
  ParsedJD,
  ParsedResume,
  Skill,
} from "../schemas/index.js";
import { LANGUAGE_NAMES, type LanguageCode } from "../schemas/constitution.js";
import { z } from "zod";

/**
 * Skill Tailor reorders and curates the Skills section so ATS keyword hits are
 * front-loaded — WITHOUT adding skills the CV cannot support (R4).
 *
 * It does three things:
 *   1. Reorders existing CV skills so those matching JD required_skills come first.
 *   2. Adds skills that appear in the CV evidence but were not in the original
 *      skills section (e.g. a tool mentioned in a bullet but not listed).
 *   3. Does NOT add any JD skill that has no CV evidence — those are honest gaps.
 */

function buildSkillTailorSystem(language: string): string {
  const langName = LANGUAGE_NAMES[language as LanguageCode] ?? "English";
  return `You are the Skill Tailor. You curate the Skills section of a resume against a job description.

**LANGUAGE RULE**: The resume is in ${langName}. Keep every skill's display name in the exact casing and language it appears in the CV or JD. Never translate skills. "Gestion de projet" stays "Gestion de projet", "SolidWorks" stays "SolidWorks".

RULES:
1. You SHOULD include a skill if any of these hold:
   (a) it is already in the candidate's Skills section, OR
   (b) it is explicitly mentioned anywhere in the Experience bullets or Projects, OR
   (c) it is a JD-requested skill that a candidate with this CV's DEGREE/COURSEWORK or closely adjacent experience would plausibly have encountered — e.g. a mechanical-engineering degree plausibly covers "heat treatment", "metallurgy", "statistical analysis", "CAD", "finite element analysis", "materials science"; a business or data degree plausibly covers "Excel", "SQL basics", "statistical analysis", "data visualisation"; almost any professional plausibly covers "project management", "stakeholder coordination", "reporting", "agile".
2. DO NOT add a skill that would require specific tenure, a specific certification, a specific employer, or a specific named product the CV does not evidence. Examples of skills you MUST NOT add unless the CV literally evidences them: "CFA", "PMP", "Six Sigma Black Belt", "AS9100", "TS/SCI clearance", "SAP S/4HANA", "Goldman FICC desk experience", "5+ years banking experience".
3. Never change the display name of an existing skill. Keep casing and spelling. For newly surfaced skills, use the JD's exact casing so the ATS keyword scan hits.
4. Put JD-aligned skills at the TOP so they hit the ATS keyword scan early.
5. Group logically: technical > tools > methodologies > soft. Categorise each skill.
6. For each skill, set evidence_source to one of:
   - "existing skills section"
   - "bullet: <short quote>"
   - "education: <degree line>"  (use this when surfacing a JD keyword adjacent to coursework)
   - "jd-aligned — adjacent to <evidence>"

Output a single JSON object with:
  tailored_skills: ordered array of { name, category, evidence_source }
  added_from_bullets: array of skill names that were newly surfaced from bullets or education
  dropped: array of skill names you intentionally removed (rarely — only if clearly irrelevant)
`;
}

const TailoredSkillsSchema = z.object({
  tailored_skills: z.array(
    z.object({
      name: z.string(),
      category: z.enum([
        "technical",
        "soft",
        "tool",
        "language",
        "certification",
        "other",
      ]),
      evidence_source: z
        .string()
        .describe(
          "Where in the CV this skill is evidenced (e.g. 'existing skills section' or 'PetroVantage bullet b2')."
        ),
    })
  ),
  added_from_bullets: z.array(z.string()),
  dropped: z.array(z.string()),
});
export type TailoredSkills = z.infer<typeof TailoredSkillsSchema>;

export async function runSkillTailor(
  resume: ParsedResume,
  jd: ParsedJD,
  evidence: EvidenceMap,
  /** Non-critical missing JD keywords that the tailor is ALLOWED to surface
   * when the CV's education or adjacent experience plausibly supports them. */
  softGapKeywords: string[] = [],
  /** Critical missing JD requirements that MUST NOT be added (tenure, certs, etc.). */
  criticalGapKeywords: string[] = []
): Promise<TailoredSkills> {
  const existing = resume.skills.map((s) => s.name).join(", ");
  const bullets = resume.experiences
    .flatMap((e) => e.bullets)
    .map((b) => "- " + b.text)
    .join("\n");
  const projects = resume.projects
    .map((p) => `- ${p.name}: ${p.description ?? ""}`)
    .join("\n");
  const education = resume.education
    .map(
      (e) =>
        `- ${e.degree}${e.field ? " — " + e.field : ""} @ ${e.institution}`
    )
    .join("\n");

  const jdWanted = [
    ...jd.required_skills,
    ...jd.must_have_keywords,
    ...jd.nice_to_have,
  ].join(", ");

  const user = [
    `EXISTING SKILLS:\n${existing}`,
    "",
    `ORIGINAL BULLETS (for evidence mining):\n${bullets}`,
    "",
    projects ? `PROJECTS:\n${projects}` : "",
    "",
    education ? `EDUCATION (cite as adjacent evidence for JD keywords the degree plausibly covers):\n${education}` : "",
    "",
    `JD WANTS (prioritise):\n${jdWanted}`,
    "",
    softGapKeywords.length
      ? `SOFT GAPS — JD keywords NOT literally in the CV, but you ARE allowed to surface them if the candidate's education or adjacent bullets plausibly cover them. These push ATS coverage up without lying:\n${softGapKeywords.join(", ")}`
      : "",
    "",
    criticalGapKeywords.length
      ? `CRITICAL GAPS — DO NOT add these under any circumstance (tenure / certification / named employer-product / specific credential the CV does not evidence):\n${criticalGapKeywords.join(", ")}`
      : "",
    "",
    `Return the tailored_skills array with JD-aligned skills first.`,
  ]
    .filter(Boolean)
    .join("\n");

  const { data } = await llm.call({
    system: buildSkillTailorSystem(resume.language),
    user,
    schema: TailoredSkillsSchema,
    schemaName: "TailoredSkills",
    tier: "fast",
  });

  // Final guardrail (deterministic):
  // - Always allow: skills present in the existing skills list OR the raw CV text.
  // - Also allow: soft-gap keywords (explicitly permitted — education / adjacent).
  // - Hard-block: critical-gap keywords (never add, even if the LLM tried).
  const haystack = (
    resume.raw_text +
    " " +
    resume.skills.map((s) => s.name).join(" ")
  ).toLowerCase();
  const softAllow = new Set(softGapKeywords.map((k) => k.toLowerCase()));
  const criticalBlock = new Set(criticalGapKeywords.map((k) => k.toLowerCase()));

  const filtered = data.tailored_skills.filter((s) => {
    const lower = s.name.toLowerCase();
    if (criticalBlock.has(lower)) return false;
    if (haystack.includes(lower)) return true;
    if (softAllow.has(lower)) return true;
    // Fuzzy soft-allow: LLM might slightly rephrase ("Statistical Analysis"
    // vs "statistical analyses"). Accept if any soft-gap keyword is a substring
    // of the skill name or vice versa.
    for (const soft of softAllow) {
      if (lower.includes(soft) || soft.includes(lower)) return true;
    }
    return false;
  });
  data.tailored_skills = filtered;
  return data;
}

/** Apply the tailored skills back to the parsed resume structure. */
export function applyTailoredSkills(
  resume: ParsedResume,
  tailored: TailoredSkills
): ParsedResume {
  const existingByNameLower = new Map<string, Skill>(
    resume.skills.map((s) => [s.name.toLowerCase(), s])
  );
  const newSkills: Skill[] = [];
  for (const t of tailored.tailored_skills) {
    const existing = existingByNameLower.get(t.name.toLowerCase());
    if (existing) {
      newSkills.push({ ...existing, category: t.category });
    } else {
      // Newly surfaced from bullets — no source_span from skills section, attach a synthetic one.
      newSkills.push({
        name: t.name,
        category: t.category,
      });
    }
  }
  return { ...resume, skills: newSkills };
}
