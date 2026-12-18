// Stop hook: before the agent says it's done, check the uncommitted work.
// Runs typecheck, ESLint on changed code files and the full unit suite, in parallel.
// Exit 2 sends the failures back so the agent keeps working instead of stopping.
//
// - Skips when nothing but Markdown changed, or when the work is identical to the
//   last state that passed (so plain-conversation turns cost nothing).
// - Full suite, not `vitest related`: some tests watch the repo itself
//   (tests/repo-layout.test.ts) and aren't in any changed file's import graph.
// - ESLint here catches files changed through Bash/sed, which skip the per-edit hook.
// - Loop guard: after MAX_BLOCKS blocked stops in a row it lets the agent stop and
//   warns the user instead, so a check the agent can't fix never traps the session.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..");
const CACHE_DIR = join(ROOT, "node_modules", ".cache");
const STATE = join(CACHE_DIR, "stop-check.json");
const LINTED = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const MAX_BLOCKS = 3;
const MAX_OUT = 6000;

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {}

const git = (...args) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }).stdout ?? "";

// Changed paths: modified, staged and untracked (renames report the new path).
const entries = git("status", "--porcelain", "-z").split("\0").filter(Boolean);
const paths = [];
for (let i = 0; i < entries.length; i++) {
  const status = entries[i].slice(0, 2);
  paths.push(entries[i].slice(3));
  if (status.includes("R") || status.includes("C")) i++; // skip the rename/copy source path
}
const changed = paths.filter((p) => !p.endsWith(".md"));
if (changed.length === 0) process.exit(0);

// Fingerprint of the work: tracked diff plus untracked paths' size and mtime.
const hash = createHash("sha256").update(git("diff", "HEAD"));
for (const p of changed) {
  const abs = join(ROOT, p);
  if (existsSync(abs)) {
    const s = statSync(abs);
    hash.update(`${p}:${s.size}:${s.mtimeMs}`);
  }
}
const fingerprint = hash.digest("hex");

let state = { passed: null, blocks: 0 };
try {
  state = { ...state, ...JSON.parse(readFileSync(STATE, "utf8")) };
} catch {}
const save = (s) => {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(STATE, JSON.stringify(s));
};
if (state.passed === fingerprint) process.exit(0);

function run(name, args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "1" } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ name, ok: code === 0, out }));
  });
}

const bin = (...p) => join(ROOT, "node_modules", ...p);
const lintFiles = changed.filter((p) => LINTED.has(extname(p)) && existsSync(join(ROOT, p)));
const jobs = [
  run("typecheck (tsc --noEmit)", [bin("typescript", "bin", "tsc"), "--noEmit", "--pretty", "false"]),
  run("unit tests (vitest run)", [bin("vitest", "vitest.mjs"), "run", "--reporter=dot"]),
  // Against HEAD: the hook gates uncommitted work; CI compares whole PRs and pushes.
  run("lint baseline only shrinks", [join(ROOT, "scripts", "check-baseline.mjs"), "--base", "HEAD"]),
];
if (lintFiles.length) {
  jobs.push(run("eslint (changed files)", [bin("eslint", "bin", "eslint.js"), "--max-warnings", "0", "--no-warn-ignored", ...lintFiles]));
}

const results = await Promise.all(jobs);
const failed = results.filter((r) => !r.ok);
if (failed.length === 0) {
  save({ passed: fingerprint, blocks: 0 });
  process.exit(0);
}

const report = failed
  .map((r) => `--- ${r.name} failed ---\n${r.out.length > MAX_OUT ? "…" + r.out.slice(-MAX_OUT) : r.out}`)
  .join("\n");

if (input.stop_hook_active && state.blocks >= MAX_BLOCKS) {
  save({ passed: null, blocks: 0 });
  console.log(
    JSON.stringify({
      systemMessage: `Stop check still failing after ${MAX_BLOCKS} attempts (${failed.map((r) => r.name).join(", ")}). Run \`npm run check\` to see why.`,
    }),
  );
  process.exit(0);
}

save({ passed: null, blocks: input.stop_hook_active ? state.blocks + 1 : 1 });
process.stderr.write(
  `The work isn't done: these checks fail on the uncommitted changes.\n${report}\n` +
    "Fix the cause (don't skip or weaken tests, or add casts/`any`/eslint-disable to get past them). " +
    "If a failure isn't caused by this work or can't be fixed here, stop and tell the user exactly which check fails and why.\n",
);
process.exit(2);
