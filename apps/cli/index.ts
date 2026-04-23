#!/usr/bin/env node
import "dotenv/config";
import { Command } from "commander";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runPipeline } from "../../packages/pipeline/orchestrator.js";
import { readCV, readJD } from "../../packages/pipeline/ingest.js";
import { llm } from "../../packages/llm/index.js";
import type { PipelineEvent } from "../../packages/schemas/index.js";

const program = new Command();
program
  .name("tailor")
  .description("ATS Tailor — truthful multi-agent resume tailoring.")
  .requiredOption("--cv <path>", "Path to the candidate CV (.pdf/.docx/.txt/.md).")
  .requiredOption("--jd <path>", "Path to the job description (.txt/.md).")
  .option(
    "--out <path>",
    "Write the full TailorResult JSON to this file.",
    "result.json"
  )
  .option("--ats <path>", "Write the plain-text ATS-safe resume to this file.")
  .option("--html <path>", "Write the styled recruiter HTML resume to this file.")
  .option("--quiet", "Suppress live agent event logging.", false);

program.parse(process.argv);
const opts = program.opts<{
  cv: string;
  jd: string;
  out: string;
  ats?: string;
  html?: string;
  quiet: boolean;
}>();

(async () => {
  if (!llm.isConfigured()) {
    console.error(
      "No LLM provider configured. Copy .env.example to .env and fill in AZURE_OPENAI_* values."
    );
    process.exit(1);
  }
  console.log(`Using: ${llm.describe()}`);
  console.log(`CV:    ${opts.cv}`);
  console.log(`JD:    ${opts.jd}`);
  console.log("");

  const [cv_text, jd_text] = await Promise.all([
    readCV(opts.cv),
    readJD(opts.jd),
  ]);

  const onEvent = opts.quiet ? undefined : prettyEvent;
  const result = await runPipeline({ cv_text, jd_text }, { onEvent });

  const outPath = resolve(opts.out);
  await writeFile(outPath, JSON.stringify(result, null, 2));
  console.log(`\n✓ Result written to ${outPath}`);

  if (opts.ats) {
    const p = resolve(opts.ats);
    await writeFile(p, result.ats_text);
    console.log(`✓ ATS text written to ${p}`);
  }
  if (opts.html) {
    const p = resolve(opts.html);
    await writeFile(p, result.visual_html);
    console.log(`✓ HTML resume written to ${p}`);
  }

  const s = result.scores;
  console.log("");
  console.log("Scores:");
  console.log(`  Overall:              ${(s.overall * 100).toFixed(0)}%`);
  console.log(`  ATS keyword coverage: ${(s.ats_keyword_coverage * 100).toFixed(0)}%`);
  console.log(`  Evidence strength:    ${(s.evidence_strength * 100).toFixed(0)}%`);
  console.log(`  Domain honesty:       ${(s.domain_honesty * 100).toFixed(0)}%`);
  console.log(`  Readability:          ${(s.readability * 100).toFixed(0)}%`);
  console.log(`  Seniority match:      ${(s.seniority_match * 100).toFixed(0)}%`);
  console.log(`  Hallucinations:       ${s.hallucination_count}`);
  console.log("");
  if (result.skill_gaps.length) {
    console.log(`Honest skill gaps (${result.skill_gaps.length}):`);
    for (const g of result.skill_gaps) {
      console.log(`  · [${g.jd_importance}] ${g.skill}`);
    }
  }
})().catch((err) => {
  console.error("\n✗ Pipeline failed:", (err as Error).message);
  process.exit(1);
});

function prettyEvent(e: PipelineEvent): void {
  const ts = new Date().toISOString().slice(11, 19);
  switch (e.type) {
    case "agent_start":
      process.stdout.write(`[${ts}] → ${e.agent}\n`);
      break;
    case "agent_complete":
      process.stdout.write(`[${ts}] ✓ ${e.agent}  ${e.summary}\n`);
      break;
    case "agent_error":
      process.stderr.write(`[${ts}] ✗ ${e.agent}  ${e.error}\n`);
      break;
    case "verifier_report":
      if (e.report.verdict === "reject") {
        process.stdout.write(
          `[${ts}]   ⚠ rejected "${e.report.bullet_id}" — ${e.report.violations.length} violation(s)\n`
        );
      }
      break;
    case "bullet_generated":
      // Quiet by default — set DEBUG=1 for per-bullet output
      if (process.env.DEBUG) {
        process.stdout.write(
          `[${ts}]   · generated [${e.bullet.classification}] ${e.bullet.new_text.slice(0, 90)}${
            e.bullet.new_text.length > 90 ? "…" : ""
          }\n`
        );
      }
      break;
    case "progress":
      // No-op — already shown via agent_complete.
      break;
    case "pipeline_complete":
      // Final summary printed by caller.
      break;
  }
}
