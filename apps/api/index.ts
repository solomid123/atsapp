import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline } from "../../packages/pipeline/orchestrator.js";
import { llm } from "../../packages/llm/index.js";
import { renderHtmlToPdf } from "../../packages/pipeline/renderPdf.js";
import { readCV } from "../../packages/pipeline/ingest.js";
import type { PipelineEvent, TailorResult } from "../../packages/schemas/index.js";
import {
  AVAILABLE_TEMPLATES,
  runVisualFormatter,
  type TemplateId,
} from "../../packages/agents/visualFormatter.js";
import {
  deleteRun,
  getRun,
  insertResume,
  insertRun,
  isDbEnabled,
  listJobs,
  listRuns,
  markRunDone,
  markRunError,
  markRunRunning,
  upsertJob,
} from "../../packages/db/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "../web");
const EXAMPLES_DIR = resolve(__dirname, "../../examples");

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

/**
 * Session middleware — every browser gets a long-lived UUID cookie
 * (`ats_session`) which scopes all persisted rows. No login required.
 */
const SESSION_COOKIE = "ats_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 365; // 1 year
function sessionMiddleware(req: Request, res: Response, next: NextFunction) {
  let sid = String(req.cookies?.[SESSION_COOKIE] ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(sid)) {
    sid = randomUUID();
    res.cookie(SESSION_COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE * 1000,
      path: "/",
    });
  }
  (req as any).session_id = sid;
  next();
}
function sid(req: Request): string {
  return String((req as any).session_id ?? "");
}

// In-memory store for runs. Runs are discarded when the server restarts.
type RunState =
  | { status: "pending"; cv_text: string; jd_text: string; template: TemplateId; events: PipelineEvent[]; subscribers: Set<Response>; created: number }
  | { status: "running"; cv_text: string; jd_text: string; template: TemplateId; events: PipelineEvent[]; subscribers: Set<Response>; created: number }
  | { status: "done"; cv_text: string; jd_text: string; template: TemplateId; events: PipelineEvent[]; subscribers: Set<Response>; created: number; result: TailorResult }
  | { status: "error"; cv_text: string; jd_text: string; template: TemplateId; events: PipelineEvent[]; subscribers: Set<Response>; created: number; error: string };
const runs = new Map<string, RunState>();

// Permissive CORS (dev). The UI is same-origin; CORS is only here so external tools can hit it.
app.use((_, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  next();
});
app.use(sessionMiddleware);

app.get("/health", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    configured: llm.isConfigured(),
    provider: llm.describe(),
    persistence: isDbEnabled(),
  });
});

/* --------------------------------------------------------------------------
 * POST /api/upload-cv  (multipart/form-data field: "cv")
 * Parses PDF/DOCX/TXT and returns { text }.
 * ------------------------------------------------------------------------ */
app.post("/api/upload-cv", upload.single("cv"), async (req: Request, res: Response) => {
  const f = (req as any).file as Express.Multer.File | undefined;
  if (!f) {
    res.status(400).json({ error: "No file uploaded under field 'cv'." });
    return;
  }
  try {
    // readCV reads from disk; we have a buffer, so inline-parse by extension.
    const name = f.originalname.toLowerCase();
    let text = "";
    if (name.endsWith(".pdf")) {
      const { default: pdfParse } = await import("pdf-parse");
      const parsed = await pdfParse(f.buffer);
      text = parsed.text.trim();
    } else if (name.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ buffer: f.buffer });
      text = value.trim();
    } else if (name.endsWith(".txt") || name.endsWith(".md") || f.mimetype.startsWith("text/")) {
      text = f.buffer.toString("utf8").trim();
    } else {
      res.status(400).json({ error: `Unsupported file type: ${f.originalname}` });
      return;
    }
    // Persist the raw CV text so the user sees it in their history.
    let resume_id: string | null = null;
    try {
      const row = await insertResume({
        session_id: sid(req),
        filename: f.originalname,
        raw_text: text,
      });
      resume_id = row?.id ?? null;
    } catch (dbErr) {
      console.warn("[db] insertResume failed:", (dbErr as Error).message);
    }

    res.json({ text, filename: f.originalname, resume_id });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* --------------------------------------------------------------------------
 * POST /api/runs     body: { cv_text, jd_text }   -> { run_id }
 * GET  /api/runs/:id/stream   -> SSE stream of pipeline events
 * GET  /api/runs/:id/result   -> JSON final result
 * GET  /api/runs/:id/pdf      -> PDF download (recruiter version)
 * GET  /api/runs/:id/ats      -> plain text (.txt) ATS-safe version
 * GET  /api/runs/:id/html     -> styled HTML
 * ------------------------------------------------------------------------ */
app.get("/api/templates", (_req: Request, res: Response) => {
  res.json({ templates: AVAILABLE_TEMPLATES });
});

app.post("/api/runs", async (req: Request, res: Response) => {
  const cv_text = String(req.body?.cv_text ?? "").trim();
  const jd_text = String(req.body?.jd_text ?? "").trim();
  const rawTemplate = String(req.body?.template ?? "classic").trim() as TemplateId;
  const template: TemplateId =
    AVAILABLE_TEMPLATES.some((t) => t.id === rawTemplate)
      ? rawTemplate
      : "classic";
  if (!cv_text || !jd_text) {
    res.status(400).json({ error: "cv_text and jd_text required" });
    return;
  }
  if (!llm.isConfigured()) {
    res.status(500).json({ error: "LLM not configured (see .env)" });
    return;
  }
  const id = randomUUID();
  const state: RunState = {
    status: "pending",
    cv_text,
    jd_text,
    template,
    events: [],
    subscribers: new Set(),
    created: Date.now(),
  };
  runs.set(id, state);

  // ------- Persist: job + resume + run shell -------
  const session_id = sid(req);
  const resume_id_hint = typeof req.body?.resume_id === "string" ? req.body.resume_id : null;
  const job_title_hint = typeof req.body?.job_title === "string" ? req.body.job_title : null;
  const job_company_hint = typeof req.body?.job_company === "string" ? req.body.job_company : null;

  let db_job_id: string | null = null;
  let db_resume_id: string | null = resume_id_hint;
  try {
    const job = await upsertJob({
      session_id,
      title: job_title_hint,
      company: job_company_hint,
      jd_text,
    });
    db_job_id = job?.id ?? null;

    // If the client didn't attach a resume_id, snapshot the raw CV text now.
    if (!db_resume_id && cv_text) {
      const resume = await insertResume({ session_id, raw_text: cv_text });
      db_resume_id = resume?.id ?? null;
    }

    await insertRun({
      id,
      session_id,
      job_id: db_job_id,
      resume_id: db_resume_id,
      template,
    });
  } catch (dbErr) {
    console.warn("[db] persist run shell failed:", (dbErr as Error).message);
  }

  res.json({ run_id: id, job_id: db_job_id, resume_id: db_resume_id });

  // Kick off the pipeline async.
  (async () => {
    (state as any).status = "running";
    markRunRunning(id).catch((e) =>
      console.warn("[db] markRunRunning:", (e as Error).message)
    );
    const broadcast = (evt: PipelineEvent) => {
      state.events.push(evt);
      for (const sub of state.subscribers) {
        sub.write(`event: ${evt.type}\n`);
        sub.write(`data: ${JSON.stringify(evt)}\n\n`);
      }
    };
    try {
      const result = await runPipeline({ cv_text, jd_text, template }, { onEvent: broadcast });
      (state as any).status = "done";
      (state as any).result = result;
      for (const sub of state.subscribers) {
        sub.write(`event: complete\n`);
        sub.write(`data: ${JSON.stringify({ run_id: id })}\n\n`);
        sub.end();
      }
      state.subscribers.clear();

      markRunDone({
        run_id: id,
        overall_score: result.scores?.overall ?? null,
        result: result as any,
      }).catch((e) => console.warn("[db] markRunDone:", (e as Error).message));
    } catch (err) {
      (state as any).status = "error";
      (state as any).error = (err as Error).message;
      for (const sub of state.subscribers) {
        sub.write(`event: error\n`);
        sub.write(`data: ${JSON.stringify({ message: (err as Error).message })}\n\n`);
        sub.end();
      }
      state.subscribers.clear();

      markRunError({ run_id: id, error: (err as Error).message }).catch((e) =>
        console.warn("[db] markRunError:", (e as Error).message)
      );
    }
  })();
});

app.get("/api/runs/:id/stream", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const state = runs.get(id);
  if (!state) {
    res.status(404).json({ error: "run not found" });
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  // Replay any events that were emitted before the subscriber connected.
  for (const evt of state.events) {
    res.write(`event: ${evt.type}\n`);
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
  }

  if (state.status === "done") {
    res.write(`event: complete\n`);
    res.write(`data: ${JSON.stringify({ run_id: id })}\n\n`);
    res.end();
    return;
  }
  if (state.status === "error") {
    res.write(`event: error\n`);
    res.write(`data: ${JSON.stringify({ message: (state as any).error })}\n\n`);
    res.end();
    return;
  }
  state.subscribers.add(res);
  req.on("close", () => state.subscribers.delete(res));
});

app.get("/api/runs/:id/result", (req: Request, res: Response) => {
  const state = runs.get(String(req.params.id));
  if (!state || state.status !== "done") {
    res.status(404).json({ error: "result not ready" });
    return;
  }
  res.json((state as any).result);
});

app.get("/api/runs/:id/ats", (req: Request, res: Response) => {
  const state = runs.get(String(req.params.id));
  if (!state || state.status !== "done") {
    res.status(404).end();
    return;
  }
  const result: TailorResult = (state as any).result;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="resume-ats.txt"`);
  res.send(result.ats_text);
});

function htmlForRun(state: RunState, override?: string): string {
  const result: TailorResult = (state as any).result;
  const tpl =
    AVAILABLE_TEMPLATES.some((t) => t.id === override)
      ? (override as TemplateId)
      : state.template;
  if (!override || tpl === state.template) return result.visual_html;
  // Re-render with the requested template using the already-tailored resume.
  if (result.tailored_resume) {
    return runVisualFormatter(result.tailored_resume, result.final_bullets, tpl, result.jd);
  }
  return result.visual_html;
}

app.get("/api/runs/:id/html", (req: Request, res: Response) => {
  const state = runs.get(String(req.params.id));
  if (!state || state.status !== "done") {
    res.status(404).end();
    return;
  }
  const override = req.query.template ? String(req.query.template) : undefined;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(htmlForRun(state, override));
});

/** Cache rendered PDF bytes keyed by `${run_id}::${template}` so template
 *  switches and preview reloads are instant after first render. Puppeteer
 *  takes ~2-4s per render; this matters for UX. */
const pdfCache = new Map<string, Buffer>();

app.get("/api/runs/:id/pdf", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const state = runs.get(id);
  if (!state || state.status !== "done") {
    res.status(404).end();
    return;
  }
  const override = req.query.template ? String(req.query.template) : undefined;
  const tpl =
    override && AVAILABLE_TEMPLATES.some((t) => t.id === override)
      ? override
      : state.template;
  const cacheKey = `${id}::${tpl}`;
  const download = req.query.download === "1" || req.query.download === "true";

  try {
    let pdf = pdfCache.get(cacheKey);
    if (!pdf) {
      const html = htmlForRun(state, override);
      pdf = await renderHtmlToPdf(html);
      pdfCache.set(cacheKey, pdf);
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="resume-tailored.pdf"`
    );
    res.send(pdf);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* --------------------------------------------------------------------------
 * History endpoints (Supabase-backed; empty arrays if DB disabled)
 * ------------------------------------------------------------------------ */
app.get("/api/history/runs", async (req: Request, res: Response) => {
  try {
    const rows = await listRuns(sid(req));
    res.json({ runs: rows });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get("/api/history/jobs", async (req: Request, res: Response) => {
  try {
    const rows = await listJobs(sid(req));
    res.json({ jobs: rows });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/** Rehydrate a past run from Supabase back into the in-memory map so the
 *  existing /stream, /result, /html, /pdf, /ats endpoints all just work. */
app.post("/api/history/runs/:id/rehydrate", async (req: Request, res: Response) => {
  const run_id = String(req.params.id);
  try {
    const row = await getRun(run_id, sid(req));
    if (!row) {
      res.status(404).json({ error: "run not found" });
      return;
    }
    if (row.status !== "done" || !row.result) {
      res.status(409).json({ error: `run is ${row.status}, no result to rehydrate` });
      return;
    }
    if (!runs.has(run_id)) {
      runs.set(run_id, {
        status: "done",
        cv_text: "",
        jd_text: "",
        template: (row.template as TemplateId) ?? "classic",
        events: [],
        subscribers: new Set(),
        created: new Date(row.created_at).getTime(),
        result: row.result as unknown as TailorResult,
      });
    }
    res.json({ ok: true, run_id });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.delete("/api/history/runs/:id", async (req: Request, res: Response) => {
  const run_id = String(req.params.id);
  try {
    const ok = await deleteRun(run_id, sid(req));
    runs.delete(run_id);
    res.json({ ok });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* --------------------------------------------------------------------------
 * Static web UI served from apps/web/
 * ------------------------------------------------------------------------ */
app.use(express.static(PUBLIC_DIR));
app.use("/examples", express.static(EXAMPLES_DIR));
app.get("/", (_req: Request, res: Response) => {
  res.sendFile(resolve(PUBLIC_DIR, "index.html"));
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`\n  ATS Tailor running at  http://localhost:${port}`);
  console.log(`  Provider:              ${llm.describe()}`);
  console.log(`  Persistence:           ${isDbEnabled() ? "Supabase (enabled)" : "in-memory only"}\n`);
});
