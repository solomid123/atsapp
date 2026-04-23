import type { BulletCandidate, ParsedJD, ParsedResume } from "../schemas/index.js";
import { renderClassic } from "./templates/classic.js";
import { renderBanking } from "./templates/banking.js";

export type TemplateId = "classic" | "banking";

export const AVAILABLE_TEMPLATES: Array<{
  id: TemplateId;
  label: string;
  description: string;
}> = [
  {
    id: "classic",
    label: "Academic — Times Serif",
    description:
      "Times / Latin Modern Roman serif body, centered bold name, monospace contact line, thick light-grey section rules, bold company + right-aligned dates. Clean academic/technical look modelled on LaTeX CVs.",
  },
  {
    id: "banking",
    label: "ModernCV — Classic Blue",
    description:
      "Sans-serif body, two-column header (thin-first / bold-last name, right-aligned contact icons), blue section rules, date gutter on the left of each entry. Modelled on LaTeX moderncv classic.",
  },
];

/**
 * Visual Formatter — dispatches to the user-chosen template and produces the
 * full HTML document that Puppeteer renders to PDF.
 */
export function runVisualFormatter(
  resume: ParsedResume,
  finalBullets: BulletCandidate[],
  template: TemplateId = "classic",
  jd?: ParsedJD
): string {
  switch (template) {
    case "banking":
      return renderBanking(resume, finalBullets, jd);
    case "classic":
    default:
      return renderClassic(resume, finalBullets, jd);
  }
}

