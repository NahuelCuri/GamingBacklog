// `npm run db:seed`: fills LOCAL Supabase with fake people (docs/LOCAL_SEED_PLAN.md).
// Local only: the URL and service key come from `npx supabase status`, never from
// .env.local or the environment, and non-local hosts are refused.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { Item } from "@/lib/collection/types";
import { fromObj, type Platform, type Row } from "../../supabase/functions/_shared/rows";
import { buildSeed, PEOPLE, SEED_DOMAIN, type ShareableFieldRow } from "./build";

const ROOT = join(import.meta.dirname, "..", "..");
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;

function die(message: string): never {
  console.error(`db:seed: ${message}`);
  process.exit(1);
}

function localStack(): { url: string; serviceKey: string } {
  let raw: string;
  try {
    raw = execSync("npx supabase status -o json", { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return die("Local Supabase is not running. Start it with: npm run db:start");
  }
  const status: Record<string, unknown> = JSON.parse(raw);
  const url = status.API_URL;
  const serviceKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
  if (typeof url !== "string" || typeof serviceKey !== "string") return die("Could not read API_URL and the service key from supabase status.");
  if (!LOCAL_HOST.test(new URL(url).hostname)) return die(`refusing non-local Supabase at ${url}`);
  return { url, serviceKey };
}

const stack = localStack();
const sb = createClient(stack.url, stack.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const password = process.env.LOCAL_SEED_PASSWORD ?? "seed-local-only";

async function insert(table: string, rows: Row[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from(table).insert(rows.slice(i, i + 200));
    if (error) die(`${table}: ${error.message}`);
  }
}

async function readFields(): Promise<ShareableFieldRow[]> {
  const { data, error } = await sb.from("shareable_fields").select("scope,field,locked,default_friends,default_public");
  if (error) die(`shareable_fields: ${error.message}`);
  return data ?? [];
}

async function readPlatforms(): Promise<Platform[]> {
  const { data, error } = await sb.from("platforms").select("id,name,family");
  if (error) die(`platforms: ${error.message}`);
  return data ?? [];
}

const pool = (name: string): Item[] => JSON.parse(readFileSync(join(ROOT, "public", "seeds", `${name}.json`), "utf8"));

async function deleteSeededUsers(): Promise<number> {
  // Collect first, then delete: deleting while paging shifts later users onto pages already read.
  const seeded: string[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) die(`auth users: ${error.message}`);
    for (const u of data.users) if (u.email?.endsWith(`@${SEED_DOMAIN}`)) seeded.push(u.id);
    if (data.users.length < 200) break;
  }
  for (const id of seeded) {
    const res = await sb.auth.admin.deleteUser(id);
    if (res.error) die(`auth users: ${res.error.message}`);
  }
  return seeded.length;
}

async function main(): Promise<void> {
  const removed = await deleteSeededUsers();

  const ids: Record<string, string> = {};
  for (const p of PEOPLE) {
    const { data, error } = await sb.auth.admin.createUser({ email: `${p.handle}@${SEED_DOMAIN}`, password, email_confirm: true });
    if (error) die(`auth users: ${p.handle}: ${error.message}`);
    ids[p.handle] = data.user.id;
  }

  const fields = await readFields();
  const platforms = await readPlatforms();
  const plan = buildSeed({ ids, fields, pools: { games: pool("games"), books: pool("books"), movies: pool("movies") } });

  // A trigger on auth.users already created a bare profile per user: fill those in.
  const { error: profileError } = await sb.from("profiles").upsert(plan.profiles, { onConflict: "user_id" });
  if (profileError) die(`profiles: ${profileError.message}`);
  await insert("friendships", plan.friendships);
  await insert("library_settings", plan.librarySettings);
  await insert("library_share_rules", plan.libraryShareRules);
  for (const c of ["games", "books", "movies"] as const) {
    await insert(c, plan[c].map((x) => ({ ...fromObj(c, x.item, { platforms }), user_id: x.userId })));
  }
  await insert("profile_cards", plan.profileCards);
  await insert("trips", plan.trips.map((x) => ({ ...fromObj("trips", { ...x.trip }), owner_id: x.ownerId, added_by: x.ownerId })));
  await insert("trip_cards", plan.tripCards.map((x) => ({ ...fromObj("trip_cards", { ...x.card }), added_by: x.ownerId })));
  await insert("trip_share_rules", plan.tripShareRules);
  await insert("trip_share_settings", plan.tripShareSettings);

  const accepted = plan.friendships.filter((f) => f.status === "accepted").length;
  console.log(`Seeded local Supabase (replaced ${removed} earlier seeded users):`);
  console.log(`  people:      ${plan.profiles.length}`);
  console.log(`  friendships: ${plan.friendships.length} (${accepted} accepted, ${plan.friendships.length - accepted} pending)`);
  console.log(`  items:       ${plan.games.length} games, ${plan.books.length} books, ${plan.movies.length} movies`);
  console.log(`  cards:       ${plan.profileCards.length}`);
  console.log(`  trips:       ${plan.trips.length} (${plan.tripCards.length} trip cards)`);
  console.log(`Sign in as demo@${SEED_DOMAIN} (password: see docs/LOCAL_TESTING.md)`);
}

main().catch((e: unknown) => die(e instanceof Error ? e.message : String(e)));
