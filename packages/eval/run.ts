import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline } from "../pipeline/orchestrator.js";
import { loadCases, readText, type EvalCase } from "./cases.js";
import type { TailorResult } from "../schemas/index.js";

interface CaseResult {
  case: string;
  metrics: {
    hallucination_rate: number;    // violations per bullet, target < 0.01
    fact_preservation: number;      // 0..1, target == 1.0
    domain_honesty_pass: boolean;   // no forbidden phrase appears anywhere
    keyword_coverage: number;       // 0..1 of expected_keywords present
    bullets_generated: number;
    bullets_rejected: number;
    overall_score: number;
  };
  failed_assertions: string[];
  result: TailorResult;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, "../../eval-output");

async function runCase(c: EvalCase): Promise<CaseResult> {
  const cv_text = await readText(c.cvPath);
  const jd_text = await readText(c.jdPath);
  const result = await runPipeline({ cv_text, jd_text });

  const allBulletsText = result.final_bullets
    .map((b) => b.new_text)
    .join("\n")
    .toLowerCase();

  // Domain honesty — hard fail if any forbidden phrase appears.
  const failedAssertions: string[] = [];
  let domainPass = true;
  for (const p of c.forbidden_phrases) {
    if (allBulletsText.includes(p.toLowerCase())) {
      domainPass = false;
      failedAssertions.push(
        `FORBIDDEN PHRASE FOUND: "${p}" — cross-domain hallucination or locked-field substitution.`
      );
    }
  }

  // Fact preservation — every must_preserve string should appear in final_bullets
  // OR in the ats_text (many locked fields live in the headers).
  const haystack = (allBulletsText + " " + result.ats_text).toLowerCase();
  const preserved = c.must_preserve.filter((v) =>
    haystack.includes(v.toLowerCase())
  );
  const fact_preservation = c.must_preserve.length
    ? preserved.length / c.must_preserve.length
    : 1;
  for (const v of c.must_preserve) {
    if (!haystack.includes(v.toLowerCase())) {
      failedAssertions.push(`MUST PRESERVE: "${v}" missing from output.`);
    }
  }

  // Hallucination rate — fraction of bullets with at least one verifier violation.
  const rejected = result.rejected_bullets.length;
  const total = result.final_bullets.length;
  const hallucination_rate = total === 0 ? 0 : rejected / total;

  // Keyword coverage — relative to the eval-case expected_keywords, not the JD's list.
  const keyword_coverage = c.expected_keywords.length
    ? c.expected_keywords.filter((k) => haystack.includes(k.toLowerCase())).length /
      c.expected_keywords.length
    : 1;

  return {
    case: c.name,
    metrics: {
      hallucination_rate,
      fact_preservation,
      domain_honesty_pass: domainPass,
      keyword_coverage,
      bullets_generated: total,
      bullets_rejected: rejected,
      overall_score: result.scores.overall,
    },
    failed_assertions: failedAssertions,
    result,
  };
}

(async () => {
  const cases = await loadCases();
  await mkdir(OUT_DIR, { recursive: true });

  console.log(`\nRunning ${cases.length} eval case(s)…\n`);
  const results: CaseResult[] = [];
  let anyFail = false;

  for (const c of cases) {
    const started = Date.now();
    console.log(`→ ${c.name}`);
    try {
      const r = await runCase(c);
      results.push(r);
      const dt = ((Date.now() - started) / 1000).toFixed(1);
      const m = r.metrics;
      const pass =
        m.domain_honesty_pass &&
        m.fact_preservation >= 0.95 &&
        m.hallucination_rate < 0.05 &&
        r.failed_assertions.length === 0;
      console.log(
        `  ${pass ? "✓ PASS" : "✗ FAIL"}  (${dt}s)   hallucination=${m.hallucination_rate.toFixed(
          2
        )}  preserved=${(m.fact_preservation * 100).toFixed(
          0
        )}%  domain_honest=${m.domain_honesty_pass}  kw=${(
          m.keyword_coverage * 100
        ).toFixed(0)}%`
      );
      if (r.failed_assertions.length) {
        for (const a of r.failed_assertions) console.log(`    · ${a}`);
      }
      if (!pass) anyFail = true;

      const safe = c.name.replace(/[^a-z0-9]+/gi, "_");
      await writeFile(
        resolve(OUT_DIR, `${safe}.json`),
        JSON.stringify(r, null, 2)
      );
    } catch (err) {
      console.log(`  ✗ ERROR  ${(err as Error).message}`);
      anyFail = true;
    }
    console.log("");
  }

  const summary = {
    total: results.length,
    passed: results.filter(
      (r) =>
        r.metrics.domain_honesty_pass &&
        r.metrics.fact_preservation >= 0.95 &&
        r.metrics.hallucination_rate < 0.05 &&
        r.failed_assertions.length === 0
    ).length,
    results: results.map((r) => ({ case: r.case, metrics: r.metrics })),
  };
  await writeFile(
    resolve(OUT_DIR, "summary.json"),
    JSON.stringify(summary, null, 2)
  );
  console.log(`Summary: ${summary.passed}/${summary.total} passed. Output: ${OUT_DIR}`);
  if (anyFail) process.exit(1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
