/**
 * Supabase client factory.
 *
 * Returns a singleton client keyed on env vars, or `null` when Supabase
 * is not configured. All call sites must handle the `null` case — the
 * app is designed to DEGRADE GRACEFULLY (in-memory only) when no DB is
 * wired up, so developers can contribute without needing Supabase creds.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types.js";

export type DB = SupabaseClient<Database>;

let cached: DB | null | undefined;

/** Returns the service-role Supabase client, or null if env is missing. */
export function getSupabase(): DB | null {
  if (cached !== undefined) return cached;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    if (process.env.NODE_ENV !== "test") {
      // eslint-disable-next-line no-console
      console.warn(
        "[db] Supabase not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing). " +
          "Persistence disabled; runs will live in memory only."
      );
    }
    cached = null;
    return null;
  }

  cached = createClient<Database>(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "x-client-info": "ats-tailor-api" },
    },
  });
  return cached;
}

/** True if persistence is available. Cheap — reads env, not the network. */
export function isDbEnabled(): boolean {
  return getSupabase() !== null;
}
