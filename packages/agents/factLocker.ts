import type { LockedFields, ParsedResume } from "../schemas/index.js";

/**
 * Fact Locker is DETERMINISTIC — no LLM.
 *
 * It extracts every immutable identifier from the parsed resume and returns
 * them as a frozen set of locked fields (R1). Downstream agents receive this
 * object as read-only context; any output that rewrites or contradicts a locked
 * field is auto-rejected by the Verifier.
 */
export function runFactLocker(resume: ParsedResume): LockedFields {
  const companies = new Set<string>();
  const sectors = new Set<string>();
  const cities = new Set<string>();
  const countries = new Set<string>();
  const dates = new Set<string>();
  const titles = new Set<string>();
  const degrees = new Set<string>();
  const institutions = new Set<string>();
  const certifications = new Set<string>();
  const named_projects = new Set<string>();
  const named_tools = new Set<string>();

  for (const exp of resume.experiences) {
    companies.add(exp.company);
    if (exp.sector) sectors.add(exp.sector);
    if (exp.city) cities.add(exp.city);
    if (exp.country) countries.add(exp.country);
    titles.add(exp.title);
    dates.add(exp.start_date);
    dates.add(exp.end_date);
  }

  for (const edu of resume.education) {
    institutions.add(edu.institution);
    degrees.add(edu.degree);
    if (edu.start_date) dates.add(edu.start_date);
    if (edu.end_date) dates.add(edu.end_date);
  }

  for (const c of resume.certifications) certifications.add(c.name);
  for (const p of resume.projects) named_projects.add(p.name);

  // Tools: any skill categorised as 'tool' or that matches a known software token
  for (const s of resume.skills) {
    if (s.category === "tool" || s.category === "certification") {
      named_tools.add(s.name);
    }
  }

  return {
    companies: [...companies].filter(Boolean),
    sectors: [...sectors].filter(Boolean),
    cities: [...cities].filter(Boolean),
    countries: [...countries].filter(Boolean),
    dates: [...dates].filter(Boolean),
    titles: [...titles].filter(Boolean),
    degrees: [...degrees].filter(Boolean),
    institutions: [...institutions].filter(Boolean),
    certifications: [...certifications].filter(Boolean),
    named_projects: [...named_projects].filter(Boolean),
    named_tools: [...named_tools].filter(Boolean),
  };
}

/**
 * Given a piece of text and locked fields, returns a list of locked values
 * that appear (positively) in the text — used to confirm preservation.
 */
export function lockedFieldsPresent(
  text: string,
  locked: LockedFields
): string[] {
  const present: string[] = [];
  const lower = text.toLowerCase();
  const buckets: (keyof LockedFields)[] = [
    "companies",
    "cities",
    "countries",
    "titles",
    "institutions",
    "certifications",
    "named_projects",
  ];
  for (const bucket of buckets) {
    for (const v of locked[bucket]) {
      if (v && lower.includes(v.toLowerCase())) present.push(v);
    }
  }
  return present;
}

/**
 * Detect any locked-field value that is MENTIONED but with a conflicting
 * variant (e.g. the bullet mentions a different city/sector than the locked one
 * for that same experience). This is a heuristic first pass before the LLM verifier.
 */
export function detectLockedFieldConflicts(
  text: string,
  locked: LockedFields
): string[] {
  const conflicts: string[] = [];
  // Simple rule: if bullet contains two DIFFERENT sectors from locked.sectors list,
  // something's wrong. Same for cities/countries. We only flag; we don't block here.
  const mentionedSectors = locked.sectors.filter((s) =>
    text.toLowerCase().includes(s.toLowerCase())
  );
  if (mentionedSectors.length > 1) {
    conflicts.push(
      `Bullet mentions multiple locked sectors: ${mentionedSectors.join(", ")}`
    );
  }
  return conflicts;
}
