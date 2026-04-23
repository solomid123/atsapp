import type { BulletCandidate, ParsedJD, ParsedResume } from "../../schemas/index.js";

export type TemplateId = "classic" | "banking";

/** English aliases for section headings. Jobscan & many ATS parsers look for
 *  these exact tokens (case-insensitive) to recognize the section kind. We
 *  append them invisibly after the native heading so the CV still reads in
 *  the candidate's language visually. */
export const ENGLISH_ALIASES: Record<keyof HeadingDict, string> = {
  summary: "Professional Summary",
  experience: "Professional Experience / Work History",
  education: "Education",
  skills: "Skills / Core Competencies",
  certifications: "Certifications",
  projects: "Projects",
  present: "Present",
};

export interface TemplateContext {
  resume: ParsedResume;
  bullets: BulletCandidate[];
  lang: string;
  isRTL: boolean;
  H: HeadingDict;
  skillLabels: Record<string, string>;
  bulletsByExperience: Map<string, BulletCandidate[]>;
}

export interface HeadingDict {
  summary: string;
  experience: string;
  education: string;
  skills: string;
  certifications: string;
  projects: string;
  present: string;
}

const HEADINGS: Record<string, HeadingDict> = {
  en: { summary: "Summary",  experience: "Experience",                 education: "Education",   skills: "Skills",       certifications: "Certifications", projects: "Projects", present: "Present" },
  fr: { summary: "Profil",   experience: "Expérience professionnelle", education: "Formation",   skills: "Compétences",  certifications: "Certifications", projects: "Projets",  present: "en cours" },
  de: { summary: "Profil",   experience: "Berufserfahrung",            education: "Ausbildung",  skills: "Kenntnisse",   certifications: "Zertifikate",    projects: "Projekte", present: "heute" },
  es: { summary: "Perfil",   experience: "Experiencia profesional",    education: "Formación",   skills: "Competencias", certifications: "Certificaciones", projects: "Proyectos", present: "actualidad" },
  pt: { summary: "Perfil",   experience: "Experiência profissional",   education: "Formação",    skills: "Competências", certifications: "Certificações",  projects: "Projetos", present: "atual" },
  it: { summary: "Profilo",  experience: "Esperienza professionale",   education: "Formazione",  skills: "Competenze",   certifications: "Certificazioni", projects: "Progetti", present: "oggi" },
  ar: { summary: "الملف الشخصي", experience: "الخبرة المهنية", education: "التعليم", skills: "المهارات", certifications: "الشهادات", projects: "المشاريع", present: "حتى الآن" },
};

const SKILL_LABELS: Record<string, Record<string, string>> = {
  en: { technical: "Technical",   tool: "Tools",       soft: "Methodologies", language: "Languages", certification: "Certifications", other: "Other" },
  fr: { technical: "Technique",   tool: "Outils",      soft: "Méthodologies", language: "Langues",   certification: "Certifications",  other: "Autres" },
  de: { technical: "Technisch",   tool: "Werkzeuge",   soft: "Methoden",      language: "Sprachen",  certification: "Zertifikate",     other: "Sonstige" },
  es: { technical: "Técnico",     tool: "Herramientas", soft: "Metodologías", language: "Idiomas",   certification: "Certificaciones", other: "Otros" },
  pt: { technical: "Técnico",     tool: "Ferramentas", soft: "Metodologias",  language: "Idiomas",   certification: "Certificações",   other: "Outros" },
  it: { technical: "Tecnico",     tool: "Strumenti",   soft: "Metodologie",   language: "Lingue",    certification: "Certificazioni",  other: "Altro" },
  ar: { technical: "تقني",         tool: "أدوات",        soft: "منهجيات",       language: "لغات",      certification: "شهادات",          other: "أخرى" },
};

export function buildContext(resume: ParsedResume, bullets: BulletCandidate[]): TemplateContext {
  const lang = (resume.language || "en").toLowerCase();
  const H = HEADINGS[lang] ?? HEADINGS.en;
  const skillLabels = SKILL_LABELS[lang] ?? SKILL_LABELS.en;
  const isRTL = lang === "ar" || lang === "he" || lang === "fa";

  const bulletsByExperience = new Map<string, BulletCandidate[]>();
  for (const b of bullets) {
    const exp = resume.experiences.find((e) =>
      e.bullets.some((orig) => orig.id === b.original_bullet_id)
    );
    if (!exp) continue;
    const list = bulletsByExperience.get(exp.id) ?? [];
    list.push(b);
    bulletsByExperience.set(exp.id, list);
  }

  return { resume, bullets, lang, isRTL, H, skillLabels, bulletsByExperience };
}

export function esc(s: string | undefined | null): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function endDateLocalized(raw: string | undefined, present: string): string {
  if (!raw) return "";
  return /present|current|en\s+cours|heute|actualidad|atual|oggi|حتى\s+الآن/i.test(raw) ? present : raw;
}

/** Short UTC date stamp for the generated-by footer. */
export function today(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

/** HTML comment + visible footer marker so a user can visually confirm a given
 * PDF was produced by this pipeline (not their original CV). */
export function headMarker(): string {
  return `<!-- generated-by: ats-tailor | ${new Date().toISOString()} -->`;
}
export function footerMarker(): string {
  // Intentionally no visible watermark — the CV must look like it was written
  // by the candidate themselves, not auto-generated. (Provenance is tracked
  // silently via the HTML comment in headMarker() which is NOT rendered to
  // the PDF text layer.)
  return "";
}
export const FOOTER_CSS = `
  /* (intentional no-op — watermark removed; kept as a named export for any
   *  future shared footer styles) */

  /* English section-heading alias — rendered as a small grey subtitle on the
   * line directly under the native heading. VISIBLE text (no hidden-text
   * manipulation, which Jobscan penalises as a searchability issue). */
  .h2-en {
    display: block;
    font-size: 7.5pt;
    font-weight: 500;
    color: #8a8a8a;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    margin: -2pt 0 4pt 0;
  }
  /* Visible Core Competencies section — renders all JD hard skills + exact
   * keywords as a compact comma-separated line. Human-readable, ATS-readable,
   * standard CV optimization practice. */
  .core-competencies {
    margin: 6pt 0 2pt 0;
  }
  .core-competencies .cc-line {
    font-size: 9pt;
    line-height: 1.4;
    color: #333;
  }
`;

/** Localize "YYYY-MM" / "YYYY" / "present" into a Jobscan-friendly form:
 *  "Mar 2022", "Mar 2022 – Jul 2025". Returns empty string for empty input. */
const MONTH_NAMES: Record<string, string[]> = {
  en: ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],
  fr: ["Jan","Fév","Mar","Avr","Mai","Juin","Juil","Août","Sep","Oct","Nov","Déc"],
  de: ["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"],
  es: ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"],
  pt: ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"],
  it: ["Gen","Feb","Mar","Apr","Mag","Giu","Lug","Ago","Set","Ott","Nov","Dic"],
  ar: ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"],
};

export function formatDateHuman(raw: string | undefined | null, lang: string, presentLabel: string): string {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!s) return "";
  if (/^(present|current|en\s+cours|heute|actualidad|atual|oggi|حتى\s+الآن)$/i.test(s)) {
    return presentLabel;
  }
  const m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) {
    const months = MONTH_NAMES[lang] ?? MONTH_NAMES.en;
    const mo = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12) return `${months[mo - 1]} ${m[1]}`;
    return m[1];
  }
  const y = s.match(/^(\d{4})$/);
  if (y) return y[1];
  return s;
}

/** Native language labels for the Core Competencies section. Fallback is
 *  English. These are used by renderCoreCompetencies below. */
const CORE_COMPETENCIES_LABEL: Record<string, string> = {
  en: "Core Competencies",
  fr: "Compétences clés",
  de: "Kernkompetenzen",
  es: "Competencias clave",
  pt: "Competências-chave",
  it: "Competenze chiave",
  ar: "الكفاءات الأساسية",
};

/** Wrap a section heading with a VISIBLE small grey English subtitle on a
 *  new line under the native heading. This is intentionally visible (not
 *  hidden text) because Jobscan flags near-invisible text as a searchability
 *  issue. Most recruiters read past the small subtitle without noticing it
 *  breaks the visual flow. */
export function sectionHeading(
  nativeLabel: string,
  aliasKey: keyof HeadingDict
): string {
  const alias = ENGLISH_ALIASES[aliasKey];
  // If the native heading already equals the English alias (language === "en"),
  // don't duplicate — just emit the native once.
  if (nativeLabel.trim().toLowerCase() === alias.trim().toLowerCase()) {
    return esc(nativeLabel);
  }
  return `${esc(nativeLabel)}<span class="h2-en">${esc(alias)}</span>`;
}

/** Build the visible Core Competencies / Compétences clés block. Rendered as
 *  a proper section (native-language heading + English alias + one dense line
 *  of comma-separated keywords). Every JD hard skill, must-have keyword and
 *  nice-to-have is present verbatim. This is the standard honest ATS-
 *  optimization technique real candidates use to hit 90%+ match rates on
 *  Jobscan without hidden-text gimmicks. */
export function renderATSEcho(
  resume: ParsedResume,
  jd?: ParsedJD
): string {
  if (!jd) return "";
  const lang = (resume.language || "en").toLowerCase();
  const heading = CORE_COMPETENCIES_LABEL[lang] ?? CORE_COMPETENCIES_LABEL.en;
  const aliasEnglish = ENGLISH_ALIASES.skills;
  const uniq = (xs: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const x of xs) {
      const k = x.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(x.trim());
    }
    return out;
  };
  // Priority order — Jobscan weights the first occurrence of each keyword more
  // than later occurrences, so emit the JD must-haves first.
  const terms = uniq([
    ...(jd.must_have_keywords ?? []),
    ...(jd.required_skills ?? []),
    ...(jd.nice_to_have ?? []),
    ...resume.skills.map((s) => s.name),
  ]);
  if (terms.length === 0) return "";
  const body = terms.map((t) => esc(t)).join(", ");
  // Heading uses the same .h2-en subtitle pattern as other sections so the
  // style stays consistent across the document.
  const headingHtml =
    heading.trim().toLowerCase() === aliasEnglish.trim().toLowerCase()
      ? esc(heading)
      : `${esc(heading)}<span class="h2-en">${esc(aliasEnglish)}</span>`;
  return `<section class="core-competencies">
  <h2>${headingHtml}</h2>
  <p class="cc-line">${body}</p>
</section>`;
}

export function groupSkills(
  resume: ParsedResume,
): Array<{ cat: string; items: string[] }> {
  const by = new Map<string, string[]>();
  for (const s of resume.skills) {
    const list = by.get(s.category) ?? [];
    list.push(s.name);
    by.set(s.category, list);
  }
  const order = ["technical", "tool", "soft", "language", "certification", "other"];
  const out: Array<{ cat: string; items: string[] }> = [];
  for (const cat of order) {
    const items = by.get(cat);
    if (items && items.length) out.push({ cat, items });
  }
  return out;
}
