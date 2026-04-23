import type {
  BulletCandidate,
  ParsedResume,
} from "../schemas/index.js";

/**
 * ATS Formatter produces a plain-text, single-column, no-table version of the
 * tailored resume optimised for Workday/Greenhouse/Taleo parsers.
 *
 * Design notes (why plain text, not styled):
 *   - ATS systems strip layout. Tables, columns, headers-in-sidebars, and text
 *     in graphics are all dropped or mangled.
 *   - Section labels MUST be unambiguous and in the CV's language.
 *   - Dates stay in a single canonical format.
 *   - No Unicode bullets (•) — use "- " which every parser handles.
 */

const HEADS: Record<string, Record<string, string>> = {
  en: { summary: "SUMMARY", experience: "EXPERIENCE", education: "EDUCATION", skills: "SKILLS", certifications: "CERTIFICATIONS", projects: "PROJECTS" },
  fr: { summary: "PROFIL", experience: "EXPÉRIENCE PROFESSIONNELLE", education: "FORMATION", skills: "COMPÉTENCES", certifications: "CERTIFICATIONS", projects: "PROJETS" },
  de: { summary: "PROFIL", experience: "BERUFSERFAHRUNG", education: "AUSBILDUNG", skills: "KENNTNISSE", certifications: "ZERTIFIKATE", projects: "PROJEKTE" },
  es: { summary: "PERFIL", experience: "EXPERIENCIA PROFESIONAL", education: "FORMACIÓN", skills: "COMPETENCIAS", certifications: "CERTIFICACIONES", projects: "PROYECTOS" },
  pt: { summary: "PERFIL", experience: "EXPERIÊNCIA PROFISSIONAL", education: "FORMAÇÃO", skills: "COMPETÊNCIAS", certifications: "CERTIFICAÇÕES", projects: "PROJETOS" },
  it: { summary: "PROFILO", experience: "ESPERIENZA PROFESSIONALE", education: "FORMAZIONE", skills: "COMPETENZE", certifications: "CERTIFICAZIONI", projects: "PROGETTI" },
  ar: { summary: "الملف الشخصي", experience: "الخبرة المهنية", education: "التعليم", skills: "المهارات", certifications: "الشهادات", projects: "المشاريع" },
};

export function runATSFormatter(
  resume: ParsedResume,
  finalBullets: BulletCandidate[]
): string {
  const H = HEADS[(resume.language ?? "en").toLowerCase()] ?? HEADS.en;
  const bulletsByExperience = new Map<string, BulletCandidate[]>();
  for (const b of finalBullets) {
    // Each original bullet belongs to exactly one experience. We look it up by id.
    const exp = resume.experiences.find((e) =>
      e.bullets.some((orig) => orig.id === b.original_bullet_id)
    );
    if (!exp) continue;
    const list = bulletsByExperience.get(exp.id) ?? [];
    list.push(b);
    bulletsByExperience.set(exp.id, list);
  }

  const lines: string[] = [];

  // Header
  if (resume.contact.name) lines.push(resume.contact.name.toUpperCase());
  const contactLine = [
    resume.contact.email,
    resume.contact.phone,
    resume.contact.location,
  ]
    .filter(Boolean)
    .join(" | ");
  if (contactLine) lines.push(contactLine);
  lines.push("");

  // Summary
  if (resume.summary) {
    lines.push(H.summary);
    lines.push(resume.summary);
    lines.push("");
  }

  // Experience
  lines.push(H.experience);
  for (const exp of resume.experiences) {
    const header =
      `${exp.title}, ${exp.company}` +
      (exp.city ? ` — ${exp.city}` : "") +
      (exp.country ? `, ${exp.country}` : "");
    lines.push(header);
    lines.push(`${exp.start_date} – ${exp.end_date}`);
    const bullets = bulletsByExperience.get(exp.id) ?? [];
    if (bullets.length > 0) {
      for (const b of bullets) lines.push(`- ${b.new_text}`);
    } else {
      // Fallback to originals if no rewrites were generated for this experience.
      for (const b of exp.bullets) lines.push(`- ${b.text}`);
    }
    lines.push("");
  }

  // Education
  if (resume.education.length > 0) {
    lines.push(H.education);
    for (const e of resume.education) {
      const parts = [e.degree, e.field].filter(Boolean).join(", ");
      const dates =
        e.start_date && e.end_date ? ` (${e.start_date} – ${e.end_date})` : "";
      lines.push(`${parts}${dates} — ${e.institution}`);
    }
    lines.push("");
  }

  // Skills
  if (resume.skills.length > 0) {
    lines.push(H.skills);
    lines.push(resume.skills.map((s) => s.name).join(", "));
    lines.push("");
  }

  // Certifications
  if (resume.certifications.length > 0) {
    lines.push(H.certifications);
    for (const c of resume.certifications) lines.push(`- ${c.name}`);
    lines.push("");
  }

  // Projects
  if (resume.projects.length > 0) {
    lines.push(H.projects);
    for (const p of resume.projects) {
      lines.push(`- ${p.name}${p.description ? ` — ${p.description}` : ""}`);
    }
    lines.push("");
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
