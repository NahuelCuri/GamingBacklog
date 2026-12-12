import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect } from "vitest";

// Helpers for the RLS suite (`npm run test:db`). Always targets the local
// Supabase stack; never reads .env.local (which points at production).

type Stack = { url: string; anonKey: string; serviceKey: string };

let cached: Stack | null = null;

export function stack(): Stack {
  if (cached) return cached;
  let status: Record<string, string>;
  try {
    status = JSON.parse(
      execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
    );
  } catch {
    throw new Error("Local Supabase is not running. Start it with: npm run db:start");
  }
  cached = {
    url: status.API_URL,
    anonKey: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
    serviceKey: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
  };
  return cached;
}

const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };

function makeClient(key: string): SupabaseClient {
  return createClient(stack().url, key, OPTS);
}

export function admin(): SupabaseClient {
  return makeClient(stack().serviceKey);
}

export function anon(): SupabaseClient {
  return makeClient(stack().anonKey);
}

export const runId = Date.now().toString(36);

let counter = 0;
export function tid(prefix: string): string {
  counter += 1;
  return `${prefix}-${runId}-${counter}`;
}

export type TestUser = { id: string; email: string; client: SupabaseClient };

export async function createUser(label: string): Promise<TestUser> {
  const email = `rls-${label}-${runId}@example.test`;
  const password = randomUUID();
  const created = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw new Error(`createUser ${label}: ${created.error?.message}`);
  const client = anon();
  const signed = await client.auth.signInWithPassword({ email, password });
  if (signed.error) throw new Error(`sign in ${label}: ${signed.error.message}`);
  return { id: created.data.user.id, email, client };
}

export async function deleteUsers(users: Array<TestUser | undefined>): Promise<void> {
  for (const u of users) {
    if (u) await admin().auth.admin.deleteUser(u.id);
  }
}

type Res = { error: { code?: string; message?: string } | null; data?: unknown };

export function expectDenied(res: Res): void {
  expect(res.error?.code).toBe("42501");
}

export function expectNoRows(res: Res): void {
  expect(res.error).toBeNull();
  expect(res.data).toEqual([]);
}
