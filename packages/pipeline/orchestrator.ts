import { EventEmitter } from "node:events";
import type {
  AuditEntry,
  BulletCandidate,
  PipelineEvent,
  TailorResult,
  VerifierReport,
} from "../schemas/index.js";
import { runResumeParser } from "../agents/resumeParser.js";
import { runJDParser } from "../agents/jdParser.js";
import { runFactLocker } from "../agents/factLocker.js";
import { runEvidenceMapper } from "../agents/evidenceMapper.js";
import { runGapAnalyzer } from "../agents/gapAnalyzer.js";
import { fallbackCandidate, runBulletRewriter } from "../agents/bulletRewriter.js";
import { runKeywordIntegrator } from "../agents/keywordIntegrator.js";
import { runVerifier } from "../agents/verifier.js";
import { runATSFormatter } from "../agents/atsFormatter.js";
import { runVisualFormatter, type TemplateId } from "../agents/visualFormatter.js";
import { runScorer } from "../agents/scorer.js";
import { applyTailoredSkills, runSkillTailor } from "../agents/skillTailor.js";

const MAX_REWRITE_RETRIES = 2;

export interface PipelineInput {
  cv_text: string;
  jd_text: string;
  template?: TemplateId;
}

export interface PipelineOptions {
  /** Emit fine-grained events for SSE / CLI progress. */
  onEvent?: (evt: PipelineEvent) => void;
}

export async function runPipeline(
  input: PipelineInput,
  opts: PipelineOptions = {}
): Promise<TailorResult> {
  const audit: AuditEntry[] = [];
  const emit = (e: PipelineEvent) => {
    opts.onEvent?.(e);
  };
  const trace = (agent: string, event: string, detail?: string) => {
    audit.push({
      timestamp: new Date().toISOString(),
      agent,
      event,
      detail,
    });
  };

  const emitStart = (agent: string) => {
    trace(agent, "start");
    emit({ type: "agent_start", agent, timestamp: new Date().toISOString() });
  };
  const emitDone = (agent: string, summary: string) => {
    trace(agent, "complete", summary);
    emit({
      type: "agent_complete",
      agent,
      timestamp: new Date().toISOString(),
      summary,
    });
  };
  const emitError = (agent: string, error: unknown) => {
    const msg = (error as Error).message ?? String(error);
    trace(agent, "error", msg);
    emit({
      type: "agent_error",
      agent,
      timestamp: new Date().toISOString(),
      error: msg,
    });
  };

  // We'll total up progress as (agents_completed / agents_total) weighted by
  // the bullet-rewriting phase which dominates.
  const totalAgents = 10;
  let completed = 0;
  const progress = () => {
    const weighted = Math.min(1, completed / totalAgents);
    emit({ type: "progress", completed, total: totalAgents, weighted });
  };

  /* -------- 1. Resume Parser -------- */
  emitStart("resume_parser");
  const resume = await safeCall("resume_parser", emitError, () =>
    runResumeParser(input.cv_text)
  );
  emitDone(
    "resume_parser",
    `Parsed ${resume.experiences.length} experiences, ${resume.skills.length} skills, ${resume.education.length} education entries.`
  );
  completed++;
  progress();

  /* -------- 2. JD Parser -------- */
  emitStart("jd_parser");
  const jd = await safeCall("jd_parser", emitError, () =>
    runJDParser(input.jd_text)
  );
  emitDone(
    "jd_parser",
    `Parsed JD: ${jd.job_title} (${jd.domain}, ${jd.seniority}) — ${jd.required_skills.length} required skills.`
  );
  completed++;
  progress();

  /* -------- 3. Fact Locker (deterministic) -------- */
  emitStart("fact_locker");
  const locked = runFactLocker(resume);
  emitDone(
    "fact_locker",
    `Locked ${locked.companies.length} companies, ${locked.cities.length} cities, ${locked.titles.length} titles, ${locked.dates.length} dates.`
  );
  completed++;
  progress();

  /* -------- 4. Evidence Mapper -------- */
  emitStart("evidence_mapper");
  const evidence = await safeCall("evidence_mapper", emitError, () =>
    runEvidenceMapper(resume, jd)
  );
  emitDone(
    "evidence_mapper",
    `Mapped ${evidence.matches.length} JD requirements. Cross-domain: ${evidence.is_cross_domain} (${evidence.cv_sector} → ${evidence.jd_sector}).`
  );
  completed++;
  progress();

  /* -------- 5. Gap Analyzer (deterministic) -------- */
  emitStart("gap_analyzer");
  const gap = runGapAnalyzer(evidence, jd);
  emitDone(
    "gap_analyzer",
    `${gap.emphasize.length} to emphasize, ${gap.reframe.length} to reframe, ${gap.honest_gaps.length} honest gaps.`
  );
  completed++;
  progress();

  /* -------- 6. Bullet Rewriter + 7. Verifier (paired loop) -------- */
  emitStart("bullet_rewriter");
  const finalBullets: BulletCandidate[] = [];
  const rejectedBullets: { candidate: BulletCandidate; report: VerifierReport }[] = [];
  const allReports: VerifierReport[] = [];

  for (const exp of resume.experiences) {
    for (const bullet of exp.bullets) {
      let attempt = 0;
      let violations: string[] = [];
      let accepted: BulletCandidate | null = null;
      let lastCandidate: BulletCandidate | null = null;
      let lastReport: VerifierReport | null = null;

      while (attempt <= MAX_REWRITE_RETRIES) {
        try {
          const candidate = await runBulletRewriter({
            experience: exp,
            bullet,
            jd,
            evidence,
            locked,
            resume,
            prior_violations: violations,
          });
          emit({ type: "bullet_generated", agent: "bullet_rewriter", bullet: candidate });
          lastCandidate = candidate;

          const report = await runVerifier({
            bullet: candidate,
            locked,
            resume,
            jd,
            is_cross_domain: evidence.is_cross_domain,
          });
          allReports.push(report);
          lastReport = report;
          emit({ type: "verifier_report", agent: "verifier", report });

          if (report.verdict === "pass" || report.verdict === "flag") {
            // Deterministic no-op guard: if the LLM returned the bullet verbatim
            // but un-integrated JD must-have keywords still have evidence in this
            // bullet's span, treat as a failure and retry with an explicit hint.
            const isNoOp =
              candidate.new_text.trim() === bullet.text.trim();
            const origLower = bullet.text.toLowerCase();
            const inSpanMatches = evidence.matches.filter(
              (m) =>
                m.classification !== "MISSING" &&
                m.evidence.some(
                  (e) =>
                    e.start >= bullet.source_span.start &&
                    e.end <= bullet.source_span.end
                )
            );
            const candidateKeywords = Array.from(
              new Set(
                [
                  ...jd.must_have_keywords,
                  ...inSpanMatches.map((m) => m.requirement),
                ].filter((k) => !origLower.includes(k.toLowerCase()))
              )
            );
            if (isNoOp && candidateKeywords.length > 0 && attempt < MAX_REWRITE_RETRIES) {
              violations = [
                `[no-op] You returned the bullet unchanged. Rewrite it and weave in at least one of these JD keywords that is NOT yet in the bullet and is supported by this bullet's evidence: ${candidateKeywords
                  .slice(0, 6)
                  .join(", ")}.`,
              ];
              attempt++;
              continue;
            }
            accepted = candidate;
            break;
          }
          // Reject — prepare retry with violation list.
          violations = report.violations.map(
            (v) => `[${v.rule}] ${v.explanation}`
          );
          attempt++;
        } catch (err) {
          emitError("bullet_rewriter", err);
          attempt++;
        }
      }

      if (accepted) {
        finalBullets.push(accepted);
      } else {
        // All attempts failed verifier — emit a fallback candidate (original preserved)
        // and log the last rejection.
        const fallback = fallbackCandidate({
          experience: exp,
          bullet,
          jd,
          evidence,
          locked,
          resume,
        });
        finalBullets.push(fallback);
        if (lastCandidate && lastReport) {
          rejectedBullets.push({ candidate: lastCandidate, report: lastReport });
        }
      }
    }
  }
  emitDone(
    "bullet_rewriter",
    `Generated ${finalBullets.length} bullets. ${rejectedBullets.length} required fallback to original.`
  );
  completed++;
  progress();

  emitDone(
    "verifier",
    `Ran ${allReports.length} verifications. ${
      allReports.filter((r) => r.verdict === "reject").length
    } rejections, ${allReports.filter((r) => r.verdict === "flag").length} flags.`
  );
  completed++;
  progress();

  /* -------- 8. Skill Tailor (runs FIRST so keyword auditor sees final skills) -------- */
  emitStart("skill_tailor");
  const criticalGapNames = gap.honest_gaps.map((g) => g.skill);
  const tailoredSkills = await runSkillTailor(
    resume,
    jd,
    evidence,
    gap.soft_gaps,
    criticalGapNames
  );
  const resumeWithTailoredSkills = applyTailoredSkills(resume, tailoredSkills);
  emitDone(
    "skill_tailor",
    `Reordered ${tailoredSkills.tailored_skills.length} skills (${tailoredSkills.added_from_bullets.length} newly surfaced from bullets/education, ${tailoredSkills.dropped.length} dropped).`
  );
  completed++;
  progress();

  /* -------- 9. Keyword Integrator (audits bullets + tailored skills) -------- */
  emitStart("keyword_integrator");
  const tailoredSkillNames = tailoredSkills.tailored_skills.map((s) => s.name);
  const keywordAudit = runKeywordIntegrator(
    jd,
    finalBullets,
    gap.honest_gaps,
    tailoredSkillNames
  );
  emitDone(
    "keyword_integrator",
    `${keywordAudit.covered.length}/${jd.must_have_keywords.length} must-have keywords covered. ${keywordAudit.missing.length} critical skill gap${keywordAudit.missing.length === 1 ? "" : "s"}.`
  );
  completed++;
  progress();

  /* -------- 9. ATS Formatter -------- */
  emitStart("ats_formatter");
  const ats_text = runATSFormatter(resumeWithTailoredSkills, finalBullets);
  emitDone("ats_formatter", `Produced ${ats_text.length} characters of ATS-safe text.`);
  completed++;
  progress();

  /* -------- 10. Visual Formatter + Scorer -------- */
  emitStart("visual_formatter");
  const visual_html = runVisualFormatter(
    resumeWithTailoredSkills,
    finalBullets,
    input.template ?? "classic",
    jd
  );
  emitDone("visual_formatter", `Produced styled HTML resume.`);
  completed++;
  progress();

  emitStart("scorer");
  const scores = runScorer({
    resume,
    jd,
    bullets: finalBullets,
    evidence,
    locked,
    verifierReports: allReports,
    keywordAudit,
  });
  emitDone(
    "scorer",
    `Overall ${(scores.overall * 100).toFixed(0)}% · ATS coverage ${(scores.ats_keyword_coverage * 100).toFixed(0)}% · domain honesty ${(scores.domain_honesty * 100).toFixed(0)}% · ${scores.hallucination_count} hallucinations blocked.`
  );

  const result: TailorResult = {
    final_bullets: finalBullets,
    rejected_bullets: rejectedBullets,
    skill_gaps: keywordAudit.missing,
    locked_fields: locked,
    evidence_map: evidence,
    scores,
    audit_log: audit,
    ats_text,
    visual_html,
    tailored_resume: resumeWithTailoredSkills,
    jd,
  };
  emit({ type: "pipeline_complete", result });
  return result;
}

async function safeCall<T>(
  agent: string,
  emitError: (agent: string, e: unknown) => void,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    emitError(agent, err);
    throw err;
  }
}

/** Convenience: EventEmitter-based interface for APIs that prefer that style. */
export class PipelineEmitter extends EventEmitter {
  async run(input: PipelineInput): Promise<TailorResult> {
    return runPipeline(input, { onEvent: (e) => this.emit("event", e) });
  }
}
