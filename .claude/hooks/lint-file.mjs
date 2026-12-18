// PostToolUse hook (Edit|Write|MultiEdit): lints the file that was just changed.
// Exit 2 sends ESLint's report back to the agent, so it fixes the code now
// instead of at the end. Warnings count: new code is held to --max-warnings 0.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..");
const LINTED = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {}
const file = input.tool_input?.file_path;
if (!file || !LINTED.has(extname(file)) || !existsSync(file)) process.exit(0);
const rel = relative(ROOT, resolve(file));
if (rel.startsWith("..")) process.exit(0); // outside the repo

const started = Date.now();
const res = spawnSync(
  process.execPath,
  [join(ROOT, "node_modules", "eslint", "bin", "eslint.js"), "--max-warnings", "0", "--no-warn-ignored", rel],
  { cwd: ROOT, encoding: "utf8" },
);
const ms = Date.now() - started;
if (process.env.LINT_HOOK_TIMING) console.error(`lint-file: ${rel} in ${ms}ms`);
if (res.status === 0) process.exit(0);

process.stderr.write(
  `ESLint found problems in ${rel}:\n${res.stdout}${res.stderr}\n` +
    "Fix the cause, not the symptom: don't add eslint-disable comments, `any`, or casts to silence a rule. " +
    "If a rule is wrong for this case, stop and tell the user why.\n",
);
process.exit(2);
