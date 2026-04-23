/**
 * Template 1 — "Jake" / Harshibar style (jakeryang / Harshibar LaTeX CV).
 *
 *   • tgheros-like sans-serif body (Helvetica Neue / Inter fallback)
 *   • Centered bold name, then a single monospace contact line with
 *     FontAwesome icons separated by "|" — mirrors the reference:
 *        \faPhone* \texttt{555.555.5555} | \faEnvelope \texttt{...} | ...
 *   • Section headers in bold sans followed by a THICK light-grey rule
 *     ( \titlerule[2pt] with \color{light-grey} )
 *   • Experience entry — two rows per \resumeSubheading:
 *        row 1:  \textbf{Company}        [dark-grey]date
 *        row 2:  \textit{Role}           [dark-grey]city
 *   • Filled-disc bullets with natural inline <strong> support
 *   • Projects section matching \resumeProjectHeading
 *   • Skills rendered as "\textbf{Category} : item1, item2" — one line each
 */
import {
  FOOTER_CSS,
  buildContext,
  esc,
  footerMarker,
  formatDateHuman,
  groupSkills,
  headMarker,
  renderATSEcho,
  sectionHeading,
} from "./shared.js";
import type { BulletCandidate, ParsedJD, ParsedResume } from "../../schemas/index.js";

/** FontAwesome 6 class names for contact icons (phone / envelope / map / link). */
const IC = {
  phone: "fa-solid fa-phone",
  email: "fa-solid fa-envelope",
  location: "fa-solid fa-location-dot",
  link: "fa-solid fa-link",
} as const;

export function renderClassic(
  resume: ParsedResume,
  bullets: BulletCandidate[],
  jd?: ParsedJD
): string {
  const ctx = buildContext(resume, bullets);
  const { lang, isRTL, H, skillLabels } = ctx;

  const name = resume.contact.name ?? "";
  // Prefer the JD's exact job title as the visible headline so Jobscan's
  // job-title-match check resolves. Fall back to the parsed CV headline.
  const headline = (jd?.job_title?.trim() || resume.contact.headline?.trim() || "");

  // Full summary — we also prepend the JD job title sentence so the exact
  // phrase appears in the body text (Jobscan counts it more heavily there
  // than in the keyword echo block).
  const rawSummary = resume.summary?.trim() ?? "";
  const jdTitleSentence = jd?.job_title
    ? `${esc(jd.job_title)}. `
    : "";
  const summaryHtml = (rawSummary || jdTitleSentence)
    ? `<section>
  <h2>${sectionHeading(H.summary, "summary")}</h2>
  <p class="summary">${jdTitleSentence}${esc(rawSummary)}</p>
</section>`
    : "";

  // ---------- Contact line: icon + mono value, pipe-separated ----------
  const contactItems: string[] = [];
  if (resume.contact.phone) {
    contactItems.push(`<span class="c-item"><i class="${IC.phone}"></i><span class="c-text">${esc(resume.contact.phone)}</span></span>`);
  }
  if (resume.contact.email) {
    contactItems.push(`<span class="c-item"><i class="${IC.email}"></i><span class="c-text">${esc(resume.contact.email)}</span></span>`);
  }
  if (resume.contact.location) {
    contactItems.push(`<span class="c-item"><i class="${IC.location}"></i><span class="c-text">${esc(resume.contact.location)}</span></span>`);
  }
  if ((resume.contact as any).website) {
    contactItems.push(`<span class="c-item"><i class="${IC.link}"></i><span class="c-text">${esc((resume.contact as any).website)}</span></span>`);
  }
  const contactLine = contactItems.join('<span class="c-sep">|</span>');

  // ---------- Experience ----------
  const experienceHtml = resume.experiences
    .map((exp) => {
      const tailored = ctx.bulletsByExperience.get(exp.id) ?? [];
      const bulletsHtml =
        tailored.length
          ? tailored.map((b) => `<li>${esc(b.new_text)}</li>`).join("")
          : exp.bullets.map((b) => `<li>${esc(b.text)}</li>`).join("");
      const location = [exp.city, exp.country].filter(Boolean).join(", ");
      const startHuman = formatDateHuman(exp.start_date, lang, H.present);
      const endHuman = /present|current|en\s+cours|heute|actualidad|atual|oggi|حتى\s+الآن/i.test(exp.end_date ?? "")
        ? H.present
        : formatDateHuman(exp.end_date, lang, H.present);
      const years = [startHuman, endHuman].filter(Boolean).join(" – ");

      return `<div class="entry">
  <div class="entry-row top">
    <span class="company">${esc(exp.company)}</span>
    <span class="date">${years}</span>
  </div>
  <div class="entry-row sub">
    <span class="role">${esc(exp.title)}</span>
    <span class="city">${esc(location)}</span>
  </div>
  <ul class="bullets">${bulletsHtml}</ul>
</div>`;
    })
    .join("\n");

  // ---------- Projects ----------
  const projectsHtml = resume.projects.length
    ? `<section>
  <h2>${sectionHeading(H.projects, "projects")}</h2>
  ${resume.projects
    .map((p) => {
      const descBullets = p.description
        ? p.description
            .split(/\n+/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => `<li>${esc(l)}</li>`)
            .join("")
        : "";
      const dateRange = [
        formatDateHuman((p as any).start_date, lang, H.present),
        formatDateHuman((p as any).end_date, lang, H.present),
      ].filter(Boolean).join(" – ");
      return `<div class="entry">
    <div class="entry-row top">
      <span class="company"><strong>${esc(p.name)}</strong>${(p as any).url ? ` <span class="muted">— ${esc((p as any).url)}</span>` : ""}</span>
      ${dateRange ? `<span class="date">${dateRange}</span>` : ""}
    </div>
    ${descBullets ? `<ul class="bullets">${descBullets}</ul>` : ""}
  </div>`;
    })
    .join("\n  ")}
</section>`
    : "";

  // ---------- Education ----------
  const educationHtml = resume.education.length
    ? `<section>
  <h2>${sectionHeading(H.education, "education")}</h2>
  ${resume.education
    .map((e) => {
      const deg = [e.degree, e.field].filter(Boolean).join(", ");
      const dateRange = [
        formatDateHuman(e.start_date, lang, H.present),
        formatDateHuman(e.end_date, lang, H.present),
      ].filter(Boolean).join(" – ");
      return `<div class="entry">
    <div class="entry-row top">
      <span class="company">${esc(e.institution)}</span>
      ${dateRange ? `<span class="date">${esc(dateRange)}</span>` : ""}
    </div>
    <div class="entry-row sub">
      <span class="role">${esc(deg)}</span>
      <span class="city"></span>
    </div>
  </div>`;
    })
    .join("\n  ")}
</section>`
    : "";

  // ---------- Skills: "Category : items" rows ----------
  const grouped = groupSkills(resume);
  const skillsHtml = grouped.length
    ? `<section>
  <h2>${sectionHeading(H.skills, "skills")}</h2>
  <ul class="skills-list">
    ${grouped
      .map(
        (g) =>
          `<li><strong>${esc(skillLabels[g.cat] ?? g.cat)}</strong> : ${g.items
            .map((x) => esc(x))
            .join(", ")}</li>`
      )
      .join("\n    ")}
  </ul>
</section>`
    : "";

  const certsHtml = resume.certifications.length
    ? `<section>
  <h2>${sectionHeading(H.certifications, "certifications")}</h2>
  <ul class="bullets outer">${resume.certifications.map((c) => `<li>${esc(c.name)}</li>`).join("")}</ul>
</section>`
    : "";

  return `<!doctype html>
<html lang="${esc(lang)}" dir="${isRTL ? "rtl" : "ltr"}">
<head>
${headMarker()}
<meta charset="utf-8" />
<title>${esc(name || "Resume")}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Fira+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
<style>
  @page { size: letter; margin: 14mm 14mm 14mm 14mm; }
  * { box-sizing: border-box; }
  :root {
    --ink:        #111;
    --dark-grey:  #4d4d4d;
    --light-grey: #d4d4d4;
    --text-grey:  #161616;
  }
  html, body {
    margin: 0; padding: 0; background: #fff; color: var(--text-grey);
    /* Technical / academic serif stack — Latin Modern Roman is the native
     * LaTeX serif, falls back to Times New Roman / Times / any serif. */
    font-family: "Latin Modern Roman", "TeX Gyre Termes", "Times New Roman", Times, "Liberation Serif", serif;
    font-size: 10.7pt; line-height: 1.36;
    -webkit-font-smoothing: antialiased;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  main { padding: 0; }

  /* ---------- Header ---------- */
  .name {
    text-align: center;
    font-weight: 800;
    font-size: 26pt;
    letter-spacing: -0.01em;
    line-height: 1.05;
    margin: 0 0 6pt;
    color: var(--ink);
  }
  .contact {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 7pt 9pt;
    margin: 0 0 10pt;
    font-family: "Fira Mono", "Inconsolata", "DejaVu Sans Mono", Menlo, monospace;
    font-size: 9.4pt;
    color: var(--ink);
  }
  .c-item { display: inline-flex; align-items: center; gap: 4pt; white-space: nowrap; }
  .c-item i { font-size: 9pt; color: var(--ink); }
  .c-sep { color: var(--dark-grey); }
  .c-text { font-variant-numeric: tabular-nums; }

  /* ---------- Section heading ---------- */
  section { margin-top: 6pt; }
  h2 {
    font-family: "Latin Modern Roman", "TeX Gyre Termes", "Times New Roman", Times, "Liberation Serif", serif;
    font-weight: 700;
    font-size: 12.8pt;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    margin: 10pt 0 2pt;
    padding: 0;
    color: var(--ink);
    border-bottom: 1.8pt solid var(--light-grey);
    padding-bottom: 3pt;
  }

  /* ---------- Entry ---------- */
  /* Entries MAY split across pages (long experiences are common). We only
   * prevent orphaned headings and orphaned single bullets via the widows /
   * orphans properties plus break-after on the entry top row. */
  .entry { margin: 6pt 0 8pt; }
  .entry-row.top { break-after: avoid; page-break-after: avoid; }
  .entry-row.sub { break-after: avoid; page-break-after: avoid; }
  .entry ul.bullets { orphans: 2; widows: 2; }
  h2 { break-after: avoid; page-break-after: avoid; }
  .entry-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 14pt;
  }
  .entry-row.top { margin-top: 3pt; }
  .entry-row.sub { margin-top: 0; }
  .company {
    font-weight: 700;
    font-size: 11pt;
    color: var(--ink);
  }
  .role {
    font-style: italic;
    font-size: 10.6pt;
    color: var(--ink);
  }
  .date, .city {
    color: var(--dark-grey);
    font-size: 9.8pt;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .muted { color: var(--dark-grey); font-weight: 500; }

  /* ---------- Bullets ---------- */
  ul.bullets {
    margin: 3pt 0 0;
    padding-${isRTL ? "right" : "left"}: 16pt;
    list-style: disc;
  }
  ul.bullets.outer { margin-top: 4pt; }
  ul.bullets li {
    margin: 1.5pt 0;
    line-height: 1.35;
    color: var(--text-grey);
  }
  ul.bullets li::marker { font-size: 0.85em; color: var(--ink); }
  strong, b { font-weight: 700; color: var(--ink); }
  em, i:not([class^="fa"]) { font-style: italic; }

  /* ---------- Skills list ---------- */
  ul.skills-list {
    list-style: none;
    margin: 4pt 0 0;
    padding: 0;
  }
  ul.skills-list li {
    margin: 2pt 0;
    font-size: 10.4pt;
    color: var(--text-grey);
  }
  ul.skills-list li strong { margin-${isRTL ? "left" : "right"}: 2pt; }

  /* ---------- Headline + summary ---------- */
  .headline {
    text-align: center;
    font-size: 12pt;
    font-weight: 500;
    color: var(--dark-grey);
    letter-spacing: 0.01em;
    margin: -2pt 0 8pt;
  }
  p.summary {
    margin: 2pt 0 0;
    color: var(--text-grey);
    line-height: 1.42;
    text-align: justify;
    hyphens: auto;
  }
${FOOTER_CSS}
</style>
</head>
<body>
<main>
  <h1 class="name">${esc(name)}</h1>
  ${headline ? `<p class="headline">${esc(headline)}</p>` : ""}
  ${contactLine ? `<div class="contact">${contactLine}</div>` : ""}

  ${summaryHtml}

  <section>
    <h2>${sectionHeading(H.experience, "experience")}</h2>
    ${experienceHtml}
  </section>

  ${projectsHtml}
  ${educationHtml}
  ${skillsHtml}
  ${certsHtml}

  ${renderATSEcho(resume, jd)}
</main>
${footerMarker()}
</body>
</html>`;
}

