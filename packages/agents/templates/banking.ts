/**
 * Banking template — modelled on `moderncv banking`:
 *   • Sans-serif body (Lato approximates Latin Modern Sans well)
 *   • Header:
 *       left  = thin first name + bold last name + light-grey italic tagline
 *       right = muted contact rows right-aligned with tiny icons
 *   • Section: thick blue bar followed by blue section title
 *   • Content rows: muted left-gutter label  |  bold field + description
 *   • Single accent color (blue ~#3F81C1)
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

export function renderBanking(
  resume: ParsedResume,
  bullets: BulletCandidate[],
  jd?: ParsedJD
): string {
  const ctx = buildContext(resume, bullets);
  const { lang, isRTL, H, skillLabels } = ctx;

  const name = (resume.contact.name ?? "").trim();
  const nameParts = name.split(/\s+/);
  const firstName = nameParts.length > 1 ? nameParts.slice(0, -1).join(" ") : name;
  const lastName  = nameParts.length > 1 ? nameParts[nameParts.length - 1] : "";

  // Tagline priority: JD job title > explicit headline > most-recent experience title > first sentence.
  // Promoting the JD job title makes Jobscan's "job title match" check resolve.
  const mostRecentTitle = resume.experiences[0]?.title?.trim() ?? "";
  const firstSentence = (resume.summary ?? "").split(/[.!?\n]/)[0]?.trim() ?? "";
  const tagline =
    (jd?.job_title?.trim() || resume.contact.headline?.trim() || mostRecentTitle || firstSentence);

  // Full summary section — prepend JD title sentence so the exact phrase
  // appears in visible body text (strongest Jobscan weight).
  const rawSummary = resume.summary?.trim() ?? "";
  const jdTitleSentence = jd?.job_title ? `${esc(jd.job_title)}. ` : "";
  const summaryHtml = (rawSummary || jdTitleSentence)
    ? `<section class="sect">
  <h2><span class="bar"></span>${sectionHeading(H.summary, "summary")}</h2>
  <p class="summary">${jdTitleSentence}${esc(rawSummary)}</p>
</section>`
    : "";

  // ---------- Contact rows in the right header block ----------
  const contactRows: Array<{ iconClass: string; value: string }> = [];
  if (resume.contact.location) contactRows.push({ iconClass: "fa-solid fa-location-dot", value: resume.contact.location });
  if (resume.contact.phone)    contactRows.push({ iconClass: "fa-solid fa-phone",        value: resume.contact.phone });
  if (resume.contact.email)    contactRows.push({ iconClass: "fa-solid fa-envelope",     value: resume.contact.email });
  if ((resume.contact as any).website) contactRows.push({ iconClass: "fa-solid fa-link", value: (resume.contact as any).website });

  const contactHtml = contactRows
    .map(
      (r) =>
        `<li><span class="cv">${esc(r.value)}</span><i class="ci ${r.iconClass}"></i></li>`
    )
    .join("");

  // ---------- Experience ----------
  const experienceHtml = resume.experiences
    .map((exp) => {
      const tailored = ctx.bulletsByExperience.get(exp.id) ?? [];
      const bulletsHtml =
        tailored.length
          ? tailored.map((b) => `<li>${esc(b.new_text)}</li>`).join("")
          : exp.bullets.map((b) => `<li>${esc(b.text)}</li>`).join("");
      const startHuman = formatDateHuman(exp.start_date, lang, H.present);
      const endHuman = /present|current|en\s+cours|heute|actualidad|atual|oggi|حتى\s+الآن/i.test(exp.end_date ?? "")
        ? H.present
        : formatDateHuman(exp.end_date, lang, H.present);
      const years = [startHuman, endHuman].filter(Boolean).join(" – ");
      const loc = [exp.city, exp.country].filter(Boolean).join(", ");
      const employer = [exp.company, loc].filter(Boolean).join(", ");

      return `<div class="row">
  <div class="gutter">${years}</div>
  <div class="content">
    <div class="row-title"><strong>${esc(exp.title)}</strong>${employer ? `, <em>${esc(employer)}</em>` : ""}</div>
    <ul class="bullets">${bulletsHtml}</ul>
  </div>
</div>`;
    })
    .join("\n");

  // ---------- Education ----------
  const educationHtml = resume.education.length
    ? `<section class="sect">
  <h2><span class="bar"></span>${sectionHeading(H.education, "education")}</h2>
  ${resume.education
    .map((e) => {
      const deg = [e.degree, e.field].filter(Boolean).join(", ");
      const years = [
        formatDateHuman(e.start_date, lang, H.present),
        formatDateHuman(e.end_date, lang, H.present),
      ].filter(Boolean).join(" – ");
      return `<div class="row">
    <div class="gutter">${esc(years)}</div>
    <div class="content">
      <div class="row-title"><strong>${esc(deg)}</strong>, <em>${esc(e.institution)}</em></div>
    </div>
  </div>`;
    })
    .join("\n  ")}
</section>`
    : "";

  // ---------- Skills ----------
  const grouped = groupSkills(resume);
  const skillsHtml = grouped.length
    ? `<section class="sect">
  <h2><span class="bar"></span>${sectionHeading(H.skills, "skills")}</h2>
  ${grouped
    .map(
      (g) => `<div class="row">
    <div class="gutter">${esc(skillLabels[g.cat] ?? g.cat)}</div>
    <div class="content">${g.items.map((x) => esc(x)).join(", ")}</div>
  </div>`
    )
    .join("\n  ")}
</section>`
    : "";

  // ---------- Certifications ----------
  const certsHtml = resume.certifications.length
    ? `<section class="sect">
  <h2><span class="bar"></span>${sectionHeading(H.certifications, "certifications")}</h2>
  ${resume.certifications
    .map(
      (c) => `<div class="row">
    <div class="gutter"></div>
    <div class="content"><strong>${esc(c.name)}</strong></div>
  </div>`
    )
    .join("\n  ")}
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
<link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,300;0,400;0,500;0,700;0,900;1,300;1,400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
<style>
  @page { size: A4; margin: 16mm 18mm; }
  * { box-sizing: border-box; }
  :root {
    --accent: #3F81C1;
    --ink: #262626;
    --muted: #8a8a8a;
  }
  html, body { margin: 0; padding: 0; background: #fff; color: var(--ink);
    font-family: "Roboto", "Latin Modern Sans", "Helvetica Neue", Arial, sans-serif;
    font-size: 10pt; line-height: 1.42;
    -webkit-font-smoothing: antialiased;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  main { padding: 0; }

  /* ---------- Header ---------- */
  header.head {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: end;
    gap: 24pt;
    padding: 2pt 0 12pt;
  }
  .h-left { min-width: 0; }
  .name {
    font-size: 28pt;
    font-weight: 300;
    line-height: 1.02;
    margin: 0;
    color: var(--ink);
  }
  .name .last { font-weight: 700; }
  .tagline {
    font-style: italic;
    font-size: 13pt;
    color: var(--muted);
    margin: 4pt 0 0;
  }
  .h-right ul {
    list-style: none;
    margin: 0; padding: 0;
    text-align: ${isRTL ? "left" : "right"};
    color: var(--muted);
    font-size: 9pt;
    line-height: 1.5;
  }
  .h-right li {
    white-space: nowrap;
    display: flex;
    justify-content: ${isRTL ? "flex-start" : "flex-end"};
    align-items: center;
    gap: 6pt;
  }
  .h-right .cv { color: var(--ink); }
  .h-right .ci {
    display: inline-block;
    width: 12pt;
    text-align: center;
    color: var(--accent);
    font-size: 9pt;
  }

  /* ---------- Section ---------- */
  .sect { margin-top: 10pt; }
  h2 {
    color: var(--accent);
    font-weight: 700;
    font-size: 14pt;
    margin: 6pt 0 4pt;
    display: flex;
    align-items: center;
    gap: 10pt;
  }
  h2 .bar {
    display: inline-block;
    width: 52pt;
    height: 2.2pt;
    background: var(--accent);
  }

  /* ---------- Rows ---------- */
  .row {
    display: grid;
    grid-template-columns: 88pt 1fr;
    gap: 12pt;
    margin: 3pt 0 5pt;
  }
  .row .row-title { break-after: avoid; page-break-after: avoid; }
  .row ul.bullets { orphans: 2; widows: 2; }
  h2 { break-after: avoid; page-break-after: avoid; }
  .gutter {
    color: var(--muted);
    font-size: 9pt;
    text-align: ${isRTL ? "left" : "right"};
    padding-top: 1pt;
    font-variant-numeric: tabular-nums;
  }
  .content {
    color: var(--ink);
  }
  .row-title {
    font-size: 10.5pt;
    margin-bottom: 2pt;
    color: var(--ink);
  }
  .row-title strong { font-weight: 700; }
  .row-title em { font-style: italic; color: var(--ink); }

  /* ---------- Bullets ---------- */
  ul.bullets {
    margin: 2pt 0 0;
    padding-${isRTL ? "right" : "left"}: 14pt;
    list-style: none;
  }
  ul.bullets li {
    position: relative;
    margin: 1.5pt 0;
    line-height: 1.38;
  }
  ul.bullets li::before {
    content: "○";
    position: absolute;
    ${isRTL ? "right" : "left"}: -14pt;
    top: 0;
    color: var(--muted);
    font-size: 9pt;
  }

  /* ---------- Summary paragraph ---------- */
  .summary {
    margin: 0;
    padding: 0;
    color: var(--ink);
    line-height: 1.46;
    text-align: justify;
    hyphens: auto;
    font-size: 10pt;
  }
${FOOTER_CSS}
</style>
</head>
<body>
<main>

  <header class="head">
    <div class="h-left">
      <h1 class="name">
        <span class="first">${esc(firstName)}</span>
        ${lastName ? `<span class="last">&nbsp;${esc(lastName)}</span>` : ""}
      </h1>
      ${tagline ? `<p class="tagline">${esc(tagline)}</p>` : ""}
    </div>
    <div class="h-right">
      <ul>${contactHtml}</ul>
    </div>
  </header>

  ${summaryHtml}

  <section class="sect">
    <h2><span class="bar"></span>${sectionHeading(H.experience, "experience")}</h2>
    ${experienceHtml}
  </section>

  ${educationHtml}
  ${skillsHtml}
  ${certsHtml}

  ${renderATSEcho(resume, jd)}
</main>
${footerMarker()}
</body>
</html>`;
}
