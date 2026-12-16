// Browser-only Supabase client (production project; access is enforced by RLS).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";

/** The app's client, typed by the generated schema (`npm run db:types`). */
export type DB = SupabaseClient<Database>;

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const IS_DEV = process.env.NODE_ENV === "development";
/** Set by `npm run dev:prod`: the user's explicit opt-in to production from a dev server. */
const ALLOW_PROD = process.env.NEXT_PUBLIC_BACKLOG_ALLOW_PROD === "1";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;

/** True for a Supabase URL on this machine (the `npm run db:start` stack). */
export function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * A dev server must not reach production unless the user opted in: agents and
 * quick checks run `next dev`, and the browser may hold a real session.
 */
export function prodBlocked(url = SB_URL, isDev = IS_DEV, allow = ALLOW_PROD): boolean {
  return isDev && !!url && !isLocalUrl(url) && !allow;
}

type Tables = Database["public"]["Tables"];
export type TableName = keyof Tables;

/**
 * The one place rows built by supabase/functions/_shared/rows.ts meet the typed
 * client. rows.ts maps columns at runtime (it is shared with the Deno MCP and can't
 * import lib/db/types.ts); tests/db/schema.db.test.ts checks its columns against the
 * real schema. Hand-written rows don't need this: type them directly.
 */
export const asInsert = <T extends TableName>(_table: T, rows: Record<string, unknown>[]) => rows as Tables[T]["Insert"][];

let client: DB | null = null;
let warned = false;

/** The shared client, or null when the env vars are missing or production is blocked in dev. */
export function getSupabase(): DB | null {
  if (!SB_URL || !KEY) return null;
  if (prodBlocked()) {
    if (!warned) {
      warned = true;
      console.warn(
        "Supabase disabled: this dev server points at production. Use `npm run dev:local` (local DB) or /dev/preview (in-memory). " +
          "Only the user may opt in, with `npm run dev:prod`.",
      );
    }
    return null;
  }
  client ??= createClient<Database>(SB_URL, KEY);
  return client;
}

/** Postgrest/Auth errors carry `message`; anything else falls back to a generic text. */
export function errorMessage(e: unknown, fallback = "Something went wrong."): string {
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string" && e.message) return e.message;
  return fallback;
}
