/**
 * Typed repository for ATS Tailor persistence.
 *
 * Every function is a no-op that returns `null` / `[]` when Supabase is
 * not configured — so the API keeps working in memory-only mode during
 * development.
 */
import { createHash } from "node:crypto";
import { getSupabase } from "./supabase.js";
import type { Database, Json } from "./types.js";

type JobRow = Database["public"]["Tables"]["jobs"]["Row"];
type ResumeRow = Database["public"]["Tables"]["resumes"]["Row"];
type RunRow = Database["public"]["Tables"]["runs"]["Row"];

export type { JobRow, ResumeRow, RunRow };

/** Deterministic SHA-1 of a JD so we can upsert-dedup by (session_id, hash). */
export function hashJD(text: string): string {
  return createHash("sha1").update(text.trim().toLowerCase()).digest("hex");
}

/* ==========================================================================
 * Resumes
 * ========================================================================== */

export async function insertResume(params: {
  session_id: string;
  filename?: string | null;
  raw_text: string;
  language?: string | null;
}): Promise<ResumeRow | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await db
    .from("resumes")
    .insert({
      session_id: params.session_id,
      filename: params.filename ?? null,
      raw_text: params.raw_text,
      language: params.language ?? null,
    })
    .select()
    .single();
  if (error) throw new Error(`insertResume: ${error.message}`);
  return data;
}

export async function listResumes(session_id: string, limit = 25): Promise<ResumeRow[]> {
  const db = getSupabase();
  if (!db) return [];
  const { data, error } = await db
    .from("resumes")
    .select()
    .eq("session_id", session_id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`listResumes: ${error.message}`);
  return data ?? [];
}

/* ==========================================================================
 * Jobs — upsert on (session_id, jd_hash) so re-pasting the same JD reuses the row.
 * ========================================================================== */

export async function upsertJob(params: {
  session_id: string;
  title?: string | null;
  company?: string | null;
  jd_text: string;
}): Promise<JobRow | null> {
  const db = getSupabase();
  if (!db) return null;
  const jd_hash = hashJD(params.jd_text);

  // Try find first (cheap), insert if not found.
  const { data: existing, error: selErr } = await db
    .from("jobs")
    .select()
    .eq("session_id", params.session_id)
    .eq("jd_hash", jd_hash)
    .maybeSingle();
  if (selErr) throw new Error(`upsertJob/select: ${selErr.message}`);
  if (existing) {
    // Update title/company if we now have better data.
    const patch: Partial<JobRow> = {};
    if (params.title && !existing.title) patch.title = params.title;
    if (params.company && !existing.company) patch.company = params.company;
    if (Object.keys(patch).length === 0) return existing;
    const { data, error } = await db
      .from("jobs")
      .update(patch)
      .eq("id", existing.id)
      .select()
      .single();
    if (error) throw new Error(`upsertJob/update: ${error.message}`);
    return data;
  }

  const { data, error } = await db
    .from("jobs")
    .insert({
      session_id: params.session_id,
      title: params.title ?? null,
      company: params.company ?? null,
      jd_text: params.jd_text,
      jd_hash,
    })
    .select()
    .single();
  if (error) throw new Error(`upsertJob/insert: ${error.message}`);
  return data;
}

export async function listJobs(session_id: string, limit = 50): Promise<JobRow[]> {
  const db = getSupabase();
  if (!db) return [];
  const { data, error } = await db
    .from("jobs")
    .select()
    .eq("session_id", session_id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`listJobs: ${error.message}`);
  return data ?? [];
}

/* ==========================================================================
 * Runs
 * ========================================================================== */

export async function insertRun(params: {
  id: string; // we pre-allocate the UUID so in-memory runs.Map and DB share it
  session_id: string;
  job_id: string | null;
  resume_id: string | null;
  template: string;
}): Promise<RunRow | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await db
    .from("runs")
    .insert({
      id: params.id,
      session_id: params.session_id,
      job_id: params.job_id,
      resume_id: params.resume_id,
      template: params.template,
      status: "pending",
    })
    .select()
    .single();
  if (error) throw new Error(`insertRun: ${error.message}`);
  return data;
}

export async function markRunRunning(run_id: string): Promise<void> {
  const db = getSupabase();
  if (!db) return;
  const { error } = await db.from("runs").update({ status: "running" }).eq("id", run_id);
  if (error) throw new Error(`markRunRunning: ${error.message}`);
}

export async function markRunDone(params: {
  run_id: string;
  overall_score: number | null;
  result: Json;
}): Promise<void> {
  const db = getSupabase();
  if (!db) return;
  const { error } = await db
    .from("runs")
    .update({
      status: "done",
      overall_score: params.overall_score,
      result: params.result,
      completed_at: new Date().toISOString(),
    })
    .eq("id", params.run_id);
  if (error) throw new Error(`markRunDone: ${error.message}`);
}

export async function markRunError(params: { run_id: string; error: string }): Promise<void> {
  const db = getSupabase();
  if (!db) return;
  const { error } = await db
    .from("runs")
    .update({
      status: "error",
      error: params.error,
      completed_at: new Date().toISOString(),
    })
    .eq("id", params.run_id);
  if (error) throw new Error(`markRunError: ${error.message}`);
}

export async function getRun(run_id: string, session_id: string): Promise<RunRow | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await db
    .from("runs")
    .select()
    .eq("id", run_id)
    .eq("session_id", session_id)
    .maybeSingle();
  if (error) throw new Error(`getRun: ${error.message}`);
  return data;
}

/** Returns the caller's recent runs joined to a trimmed projection of the
 *  related job (title/company) for a history sidebar. */
export type RunSummary = {
  id: string;
  template: string;
  status: string;
  overall_score: number | null;
  created_at: string;
  completed_at: string | null;
  job_id: string | null;
  job_title: string | null;
  job_company: string | null;
  resume_id: string | null;
  resume_filename: string | null;
};

export async function listRuns(session_id: string, limit = 50): Promise<RunSummary[]> {
  const db = getSupabase();
  if (!db) return [];
  const { data, error } = await db
    .from("runs")
    .select(
      `id, template, status, overall_score, created_at, completed_at,
       job_id, resume_id,
       jobs:job_id ( title, company ),
       resumes:resume_id ( filename )`
    )
    .eq("session_id", session_id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`listRuns: ${error.message}`);
  return (data ?? []).map((r: any) => ({
    id: r.id,
    template: r.template,
    status: r.status,
    overall_score: r.overall_score,
    created_at: r.created_at,
    completed_at: r.completed_at,
    job_id: r.job_id,
    job_title: r.jobs?.title ?? null,
    job_company: r.jobs?.company ?? null,
    resume_id: r.resume_id,
    resume_filename: r.resumes?.filename ?? null,
  }));
}

export async function deleteRun(run_id: string, session_id: string): Promise<boolean> {
  const db = getSupabase();
  if (!db) return false;
  const { error } = await db
    .from("runs")
    .delete()
    .eq("id", run_id)
    .eq("session_id", session_id);
  if (error) throw new Error(`deleteRun: ${error.message}`);
  return true;
}
