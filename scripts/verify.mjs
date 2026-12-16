// `npm run verify`: drive the app in a real browser (Playwright/Chromium) the way a
// user would, and fail on anything a user would hit: runtime exceptions, console
// errors (hydration included), failed same-origin requests, a Next error overlay,
// or a blank page. Saves a screenshot per page and a report.json in verify-output/.
//
//   npm run verify                       every /dev/preview page (in-memory data, no DB)
//   npm run verify -- games trips        only those pages
//   npm run verify -- --path "/dev/preview/?c=books&keep"   an extra path
//   npm run verify -- --db               the real app against the LOCAL Supabase stack,
//                                        signed in as a throwaway test user
//   npm run verify -- --url http://localhost:3000   reuse a running local dev server
//   --mobile (390x844 viewport), --headed (watch it)
//
// Never production: the dev server it starts gets no production config, --url must be
// a local host, and the browser aborts every request to *.supabase.co / supabase.com.
import { execFileSync, execSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "verify-output");
const BASE_PATH = "/GamingBacklog";
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;
const PROD_HOST = /(^|\.)supabase\.(co|com|in)$/;

const PREVIEW_PAGES = {
  home: "/dev/preview/?c=home",
  games: "/dev/preview/?c=games",
  books: "/dev/preview/?c=books",
  movies: "/dev/preview/?c=movies",
  wines: "/dev/preview/?c=wines",
  expenses: "/dev/preview/?c=expenses",
  trips: "/dev/preview/?c=trips",
};
// No wines: the library is unused and due for removal, and a new account can't
// write to it (no cellar), so it would always fail here.
const DB_PAGES = {
  home: "/",
  games: "/games/",
  books: "/books/",
  movies: "/movies/",
  expenses: "/expenses/",
  trips: "/trips/",
};
const TEST_EMAIL = "verify@backlog.test";

// ---- arguments -------------------------------------------------------------
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? (args.splice(i, 1), true) : false;
};
const option = (name) => {
  const values = [];
  for (let i = args.indexOf(name); i >= 0; i = args.indexOf(name)) values.push(args.splice(i, 2)[1]);
  return values;
};
const useDb = flag("--db");
const headed = flag("--headed");
const mobile = flag("--mobile");
const [url] = option("--url");
const extraPaths = option("--path");
const catalog = useDb ? DB_PAGES : PREVIEW_PAGES;
const unknown = args.filter((a) => !(a in catalog));
if (unknown.length) fail(`Unknown page(s): ${unknown.join(", ")}. Pages: ${Object.keys(catalog).join(", ")}.`);
const pages = Object.entries(catalog).filter(([name]) => args.length === 0 || args.includes(name));
if (args.length === 0 && extraPaths.length) pages.length = 0;
extraPaths.forEach((p, i) => pages.push([`path${i + 1}`, p]));

function fail(message) {
  console.error(`verify: ${message}`);
  process.exit(2);
}

// ---- local Supabase (only with --db) -----------------------------------------
function localStack() {
  let status;
  try {
    status = JSON.parse(execSync("npx supabase status -o json", { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    fail("--db needs the local Supabase stack: npm run db:start");
  }
  if (!LOCAL_HOST.test(new URL(status.API_URL).hostname)) fail(`refusing non-local Supabase at ${status.API_URL}`);
  return {
    url: status.API_URL,
    anonKey: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
    serviceKey: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
  };
}

// Recreates the test user (its rows go with it), so every run starts from an empty
// account with a fresh password.
async function freshTestUser(stack) {
  const password = `verify-${crypto.randomUUID()}`;
  const headers = { apikey: stack.serviceKey, Authorization: `Bearer ${stack.serviceKey}`, "Content-Type": "application/json" };
  const list = await fetch(`${stack.url}/auth/v1/admin/users?per_page=1000`, { headers }).then((r) => r.json());
  const existing = (list.users ?? []).find((u) => u.email === TEST_EMAIL);
  if (existing) {
    const del = await fetch(`${stack.url}/auth/v1/admin/users/${existing.id}`, { method: "DELETE", headers });
    if (!del.ok) fail(`could not delete the old test user: ${del.status} ${await del.text()}`);
  }
  const res = await fetch(`${stack.url}/auth/v1/admin/users`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email: TEST_EMAIL, password, email_confirm: true }),
  });
  if (!res.ok) fail(`could not create the test user: ${res.status} ${await res.text()}`);
  return password;
}

// ---- dev server ----------------------------------------------------------------
function freePort() {
  return new Promise((done) => {
    const srv = createServer().listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => done(port));
    });
  });
}

async function startDevServer(stack) {
  const port = await freePort();
  // Variables set here win over .env.local (which points at production).
  const env = {
    ...process.env,
    NEXT_DIST_DIR: ".next-verify", // don't share .next with a dev server you have open
    NEXT_PUBLIC_SUPABASE_URL: stack?.url ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: stack?.anonKey ?? "",
    NEXT_PUBLIC_BACKLOG_ALLOW_PROD: "",
  };
  // next dev rewrites tsconfig.json to add the custom distDir's types; put it back on stop.
  const tsconfig = join(ROOT, "tsconfig.json");
  const tsconfigText = readFileSync(tsconfig, "utf8");
  const restore = () => {
    if (readFileSync(tsconfig, "utf8") !== tsconfigText) writeFileSync(tsconfig, tsconfigText);
  };
  const child = spawn(process.execPath, [join(ROOT, "node_modules", "next", "dist", "bin", "next"), "dev", "-p", String(port)], {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      restore();
      fail(`next dev exited:\n${log}`);
    }
    try {
      await fetch(origin + BASE_PATH + "/");
      const stop = () => {
        stopTree(child);
        restore();
      };
      return { origin, stop, log: () => log };
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  stopTree(child);
  restore();
  fail(`next dev did not answer within 120s:\n${log}`);
}

function stopTree(child) {
  if (child.exitCode !== null) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
  } else child.kill("SIGTERM");
}

// ---- checks ---------------------------------------------------------------------
async function checkPage(context, origin, name, path) {
  const page = await context.newPage();
  const problems = [];
  // The app's own server, plus the local Supabase API under --db.
  const sameOrigin = (u) => u.startsWith(origin) || (stack && u.startsWith(stack.url));
  page.on("pageerror", (e) => problems.push(`uncaught exception: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console.error: ${m.text()}`);
  });
  page.on("requestfailed", (r) => {
    const reason = r.failure()?.errorText ?? "";
    if (sameOrigin(r.url()) && !reason.includes("ERR_ABORTED")) problems.push(`request failed: ${r.url()} (${reason})`);
  });
  page.on("response", async (r) => {
    if (!sameOrigin(r.url()) || r.status() < 400) return;
    const body = await r.text().catch(() => "");
    problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}${body ? ` → ${body.slice(0, 300)}` : ""}`);
  });

  const target = origin + BASE_PATH + path;
  const started = Date.now();
  try {
    const res = await page.goto(target, { waitUntil: "networkidle", timeout: 90_000 });
    if (res && res.status() >= 400) problems.push(`page answered HTTP ${res.status()}`);
    await page.waitForTimeout(500); // effects that run after the network settles
    // --db: an empty collection offers its starter set; loading it is a real write
    // through the data layer (and RLS), and leaves rows to render.
    const starter = page.getByRole("button", { name: "Load starter set" });
    if (useDb && (await starter.isVisible())) {
      await starter.click();
      await starter.waitFor({ state: "detached", timeout: 30_000 });
      await page.waitForLoadState("networkidle");
    }
  } catch (e) {
    problems.push(`navigation: ${e.message.split("\n")[0]}`);
  }
  const overlay = await page
    .evaluate(() => {
      const root = document.querySelector("nextjs-portal")?.shadowRoot;
      const dialog = root?.querySelector("[data-nextjs-dialog], [data-nextjs-error-overlay-nav]");
      return dialog ? dialog.textContent?.slice(0, 300) : null;
    })
    .catch(() => null);
  if (overlay) problems.push(`Next error overlay: ${overlay}`);
  const text = (await page.evaluate(() => document.body?.innerText ?? "").catch(() => "")).trim();
  if (text.length < 20) problems.push(`page looks blank (${text.length} characters of text)`);
  const screenshot = join(OUT, `${name}.png`);
  await page.screenshot({ path: screenshot, fullPage: true }).catch((e) => problems.push(`screenshot: ${e.message}`));
  await page.close();
  return { name, url: target, ms: Date.now() - started, ok: problems.length === 0, problems, screenshot };
}

async function signIn(context, origin, password) {
  const page = await context.newPage();
  await page.goto(origin + BASE_PATH + "/", { waitUntil: "networkidle", timeout: 90_000 });
  await page.locator('input[type="email"]').fill(TEST_EMAIL);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator('input[type="password"]').waitFor({ state: "detached", timeout: 30_000 });
  await page.close();
}

// ---- main ---------------------------------------------------------------------------
if (url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    fail(`--url is not a URL: ${url}`);
  }
  if (!LOCAL_HOST.test(host)) fail(`--url must be a local dev server (localhost/127.0.0.1), not ${host}.`);
}

const stack = useDb ? localStack() : null;
const password = stack ? await freshTestUser(stack) : null;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

console.log(url ? `Using ${url}` : `Starting next dev (${useDb ? "local Supabase" : "no database"})…`);
const server = url ? { origin: url.replace(/\/+$/, ""), stop() {}, log: () => "" } : await startDevServer(stack);

let results = [];
let blockedProd = [];
const browser = await chromium.launch({ headless: !headed });
try {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    ...(mobile && { isMobile: true, hasTouch: true }),
  });
  await context.route(
    (u) => PROD_HOST.test(u.hostname),
    (route) => {
      blockedProd.push(route.request().url());
      return route.abort("blockedbyclient");
    },
  );
  if (password) await signIn(context, server.origin, password);
  for (const [name, path] of pages) {
    const result = await checkPage(context, server.origin, name, path);
    results.push(result);
    console.log(`${result.ok ? "✓" : "✗"} ${name.padEnd(9)} ${path}  (${result.ms}ms)`);
    for (const p of result.problems) console.log(`    ${p}`);
  }
} finally {
  await browser.close();
  server.stop();
}

if (blockedProd.length) {
  results.push({ name: "production", ok: false, problems: blockedProd.map((u) => `blocked request to production: ${u}`) });
  console.log(`✗ blocked ${blockedProd.length} request(s) to production Supabase:\n    ${blockedProd.slice(0, 5).join("\n    ")}`);
}
writeFileSync(join(OUT, "report.json"), JSON.stringify({ mode: useDb ? "db" : "preview", mobile, results }, null, 2));
if (!url) writeFileSync(join(OUT, "next-dev.log"), server.log());

const failed = results.filter((r) => !r.ok);
console.log(
  failed.length
    ? `\n${failed.length} of ${results.length} failed. Screenshots and report: verify-output/`
    : `\nAll ${results.length} pages OK. Screenshots and report: verify-output/`,
);
process.exit(failed.length ? 1 : 0);
