---
title: ATS Tailor
emoji: 📄
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# ATS Tailor — Core Engine

Truthful multi-agent resume tailoring. Beats ATS keyword filters without inventing
experience the candidate doesn't have.

## Why this exists

Generic resume AIs hallucinate. Ask them to tailor an **oil & gas** CV to an
**automotive** job and they'll happily write *"3 years of automotive manufacturing
experience."* That's a lie that gets candidates blacklisted.

This engine treats truthfulness as an **architectural property**, not a prompt
suggestion. Every rewritten bullet must cite a source span in the original CV,
immutable facts (company, city, sector, dates, titles, degrees) are **locked**
and can't be rewritten, and cross-domain skill transfer uses explicit transfer
language — never fabricated domain history.

## The Constitution (R1–R7)

These rules are compiled into every agent's prompt and independently
re-checked by an adversarial Verifier.

| ID | Name | What it enforces |
|----|------|------------------|
| **R1** | Immutable Fields | Companies, sectors, cities, countries, dates, titles, degrees, institutions, certifications, named projects/tools — never altered. |
| **R2** | Evidence Gate | Every generated bullet must cite ≥ 1 `source_span` in the original CV. |
| **R3** | Domain Honesty | Cross-domain bullets use approved transfer phrases (*"transferable to"*, *"applicable to"*, *"analogous to"*). Banned: *"automotive experience"* when CV shows only oil & gas. |
| **R4** | Keyword Evidence | A JD keyword may only be injected if the CV supports the underlying skill. Otherwise → surfaced as an honest skill gap. |
| **R5** | Quantification Honesty | Numbers (%, $, team size) only if present in source. |
| **R6** | Seniority Anchor | Titles never inflated. "Junior" ≠ "Lead". |
| **R7** | Traceability | Every edit diffable: `{original, new, spans, rule, confidence}`. |

## The 10-agent pipeline

```
1. Resume Parser     →  structured CV with source_spans
2. JD Parser         →  requirements + must-have keywords + domain + seniority
3. Fact Locker       →  (deterministic) immutable fields
4. Evidence Mapper   →  classifies each JD req as DIRECT / TRANSFERABLE / ADJACENT / MISSING
5. Gap Analyzer      →  (deterministic) emphasize | reframe | honest_gaps
6. Bullet Rewriter   →  N candidates per original bullet, constrained to evidence
7. Verifier          →  ADVERSARIAL. Rejects bullets violating any rule. Up to 2 retries.
8. Keyword Integrator→  (deterministic) audits coverage + logs honest gaps
9. ATS Formatter     →  plain-text, single-column, no tables (ATS-safe)
10. Visual Formatter →  styled recruiter HTML
     + Scorer        →  ATS coverage / evidence / domain honesty / readability / seniority / hallucinations
```

The **Rewriter ↔ Verifier** loop is the safety core. The Verifier runs on a
different model when two providers are configured (cross-model adversarial check).

## Setup

Requires **Node 20+** and an Azure AI Foundry deployment.

```bash
cp .env.example .env
# edit .env:
#   AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com/openai/v1/
#   AZURE_OPENAI_API_KEY=...
#   AZURE_OPENAI_DEPLOYMENT=grok-4-20-non-reasoning    # or gpt-4o, etc.

npm install
```

## Usage

### CLI

```bash
# Tailor the included oil→automotive example
npm run cli -- --cv examples/cv-oil-gas.txt --jd examples/jd-automotive.txt \
              --out result.json --ats ats.txt --html resume.html
```

You'll see live agent events and a final score summary.

### API (for the stitch/ HTML mockups to call)

```bash
npm run api
# POST http://localhost:3001/api/tailor  { cv_text, jd_text }  → SSE stream
# POST http://localhost:3001/api/tailor-sync                   → JSON
```

The SSE stream emits: `agent_start`, `agent_complete`, `bullet_generated`,
`verifier_report`, `progress`, and finally `complete` with the full `TailorResult`.

### Evaluation harness

```bash
npm run eval
```

Runs every case in `packages/eval/cases.ts` and checks four invariants per case:

1. **Hallucination rate** < 5% (target < 1%).
2. **Fact preservation** ≥ 95% of `must_preserve` strings appear in output.
3. **Domain honesty** — 0 `forbidden_phrases` in any bullet.
4. **Keyword coverage** — fraction of `expected_keywords` present.

Non-zero exit if any case fails. Results land in `eval-output/`.

## Project layout

```
ats-tailor-core/
├── apps/
│   ├── cli/index.ts          # `tailor --cv --jd --out`
│   └── api/index.ts          # Express + SSE
├── packages/
│   ├── schemas/              # zod contracts + the Constitution
│   ├── llm/                  # Azure AI Foundry provider (OpenAI-compat)
│   ├── agents/               # the 10 agents + shared utils
│   ├── pipeline/             # orchestrator + retry-on-violation loop + file ingest
│   └── eval/                 # test set + metrics + CLI
├── examples/
│   ├── cv-oil-gas.txt
│   └── jd-automotive.txt
├── .env.example
├── package.json
└── tsconfig.json
```

## What a "good" run looks like

On the included oil→automotive case:

- **0 hallucinations** blocked (all bullets cite source; none claim automotive experience).
- **All locked fields preserved** (PetroVantage, Nile Downstream, Alexandria, Cairo, titles, dates, Cairo University, Lean Six Sigma cert).
- **Transferable bullets** use phrases like *"methodology transferable to automotive powertrain reliability"* — not *"automotive experience"*.
- **Honest gaps** surface EV powertrain / IATF 16949 / advanced Python — recommended, never injected.

## Contributing / extending

- Add a new eval case: edit `packages/eval/cases.ts` and drop the CV/JD into `examples/`.
- Add an agent: create a file under `packages/agents/`, wire it into
  `packages/pipeline/orchestrator.ts`, and emit `agent_start`/`agent_complete` events.
- Add a rule: update `packages/schemas/constitution.ts` and, if it's deterministically
  checkable, add a check in `packages/agents/verifier.ts` → `preCheckDeterministic`.

## Known limitations

- PDF parsing quality depends on the PDF. Scanned / image PDFs need OCR (not yet bundled).
- Non-English CVs work, but the Constitution's banned-phrase regex is English-only.
- The stitch/ HTML surfaces are static; wiring them to live SSE events is a small
  follow-up.
