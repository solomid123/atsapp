import { llm } from "../llm/index.js";
import {
  EvidenceMapSchema,
  type EvidenceMap,
  type ParsedJD,
  type ParsedResume,
} from "../schemas/index.js";
import { verifyAndRepairSpan } from "./util/spans.js";

const SYSTEM = `You are the Evidence Mapper. Your job is to match each JD requirement against evidence in the candidate's CV.

For each required_skill, responsibility, and must_have_keyword in the JD, assign a classification:
- DIRECT:       The CV demonstrates this skill clearly and in the same functional area as the JD.
- TRANSFERABLE: The CV demonstrates this skill in a different domain/sector; the underlying capability is portable.
- ADJACENT:     The CV shows a related capability — or the candidate's degree, coursework, or adjacent bullets plausibly cover it — that can be reframed in the target role's voice.
- MISSING:      The candidate fundamentally cannot support this claim. Reserved for items that require specific tenure, specific employer, specific product/program, specific certification/license, or specific domain credentials that are ABSENT from the CV.

BIAS (read carefully):
- Be GENEROUS with ADJACENT. If a mechanical engineering degree plausibly covers "heat treatment", "metallurgy", "statistical analysis", "CAD", "FEA", "materials science" — mark them ADJACENT, not MISSING, and cite the degree/coursework as evidence. Same for data-adjacent methods, general tooling, generic project management, reporting, stakeholder coordination, Agile, Office suite, etc.
- Reserve MISSING ONLY for items that would be a lie to claim without the specific experience. Examples of MISSING:
    • "5+ years banking experience" when the CV has 0 years in finance
    • "CFA Level II" / "PMP certified" / "Six Sigma Black Belt" / "AS9100 lead auditor" when the CV lists no such certification
    • "Experience with [specific named product/program/client]" not in the CV (e.g. "SAP S/4HANA", "A350 flap mechanism", "Goldman FICC desk")
    • "TS/SCI clearance", "FINRA Series 7", "PE license", "Board certified"
    • "Director-level" or "VP-level" experience when the CV is individual contributor
    • A master's or PhD in a specific field when the CV shows a different degree
- If the JD asks for a method/skill that a candidate with this background would plausibly have encountered in coursework or adjacent work, ALWAYS prefer ADJACENT with a brief reasoning citing the degree or adjacent bullet.
- If in doubt between DIRECT and TRANSFERABLE, choose TRANSFERABLE. If in doubt between TRANSFERABLE and ADJACENT, choose ADJACENT. If in doubt between ADJACENT and MISSING, choose ADJACENT.

For each match:
- Attach evidence as source_span(s) with exact text from the CV and approximate character offsets.
- For ADJACENT classifications based on education/coursework, cite the degree line from the CV as the span.
- Give concise reasoning (one sentence) for the classification.

Also set:
- cv_sector: the sector the CV demonstrates (infer from experiences).
- jd_sector: the domain of the JD.
- is_cross_domain: true iff they differ meaningfully.`;

export async function runEvidenceMapper(
  resume: ParsedResume,
  jd: ParsedJD
): Promise<EvidenceMap> {
  const resumeSummary = summarizeResumeForPrompt(resume);
  const jdSummary = summarizeJDForPrompt(jd);

  const { data } = await llm.call({
    system: SYSTEM,
    user: [
      "CV (parsed):",
      "<<<",
      resumeSummary,
      ">>>",
      "",
      "JD (parsed):",
      "<<<",
      jdSummary,
      ">>>",
      "",
      "Full raw CV text (for span citations):",
      "<<<",
      resume.raw_text,
      ">>>",
      "",
      "Return the evidence map. Remember: MISSING is not a failure; it is honest.",
    ].join("\n"),
    schema: EvidenceMapSchema,
    schemaName: "EvidenceMap",
    tier: "reasoning",
  });

  // Repair spans deterministically.
  for (const match of data.matches) {
    match.evidence = match.evidence
      .map((e) => verifyAndRepairSpan({ ...e, doc_id: "cv" }, resume.raw_text))
      .filter((e): e is NonNullable<typeof e> => e !== null);
    // If evidence is empty after repair and classification is not MISSING, downgrade.
    if (match.evidence.length === 0 && match.classification !== "MISSING") {
      match.classification = "MISSING";
      match.reasoning += " (Auto-downgraded: evidence spans could not be verified in CV.)";
    }
  }
  return data;
}

function summarizeResumeForPrompt(r: ParsedResume): string {
  const exps = r.experiences
    .map(
      (e) =>
        `- ${e.title} at ${e.company} (${e.sector ?? "sector unknown"}, ${
          e.city ?? ""
        }${e.country ? ", " + e.country : ""}, ${e.start_date} → ${e.end_date})\n` +
        e.bullets.map((b) => `    • ${b.text}`).join("\n")
    )
    .join("\n");
  const skills = r.skills.map((s) => s.name).join(", ");
  const edu = r.education
    .map((e) => `- ${e.degree} @ ${e.institution}`)
    .join("\n");
  return `Name: ${r.contact.name ?? "?"}\nSummary: ${
    r.summary ?? "(none)"
  }\nExperiences:\n${exps}\nSkills: ${skills}\nEducation:\n${edu}`;
}

function summarizeJDForPrompt(j: ParsedJD): string {
  return [
    `Title: ${j.job_title}`,
    `Company: ${j.company ?? "?"}`,
    `Domain: ${j.domain}`,
    `Seniority: ${j.seniority}`,
    `Required skills: ${j.required_skills.join(", ")}`,
    `Nice-to-have: ${j.nice_to_have.join(", ")}`,
    `Responsibilities:\n${j.responsibilities.map((r) => "- " + r).join("\n")}`,
    `Must-have keywords: ${j.must_have_keywords.join(", ")}`,
  ].join("\n");
}
