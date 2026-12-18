// Fails when eslint-suppressions.json grows compared with a base commit. The baseline
// records old violations so new code can't add more; it may only shrink. ESLint itself
// rejects a new violation, but not a hand-edited count, so this closes that gap.
//
//   node scripts/check-baseline.mjs [--base <ref>]
//
// Base: --base, else $BASELINE_BASE, else the merge-base with origin/next, else HEAD.
// Renamed files keep their counts. A rule that the base's eslint.config.mjs doesn't
// mention yet may be baselined (that is how a new rule is introduced); its id has to
// appear in eslint.config.mjs for this to apply.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const FILE = "eslint-suppressions.json";

/**
 * Every (file, rule) count that is higher than in the base.
 * @param {Record<string, Record<string, {count: number}>>} base
 * @param {Record<string, Record<string, {count: number}>>} now
 * @param {Map<string, string>} renamedFrom new path -> path in the base
 * @param {(rule: string) => boolean} isNewRule rules the base config didn't have
 */
export function baselineGrowth(base, now, renamedFrom = new Map(), isNewRule = () => false) {
  const grew = [];
  for (const [file, rules] of Object.entries(now)) {
    const before = base[file] ?? base[renamedFrom.get(file) ?? ""] ?? {};
    for (const [rule, { count }] of Object.entries(rules)) {
      const was = before[rule]?.count ?? 0;
      if (count > was && !isNewRule(rule)) grew.push({ file, rule, was, count });
    }
  }
  return grew;
}

function main() {
  const ROOT = resolve(import.meta.dirname, "..");
  const git = (...args) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  const ok = (r) => r.status === 0;

  const argBase = process.argv.indexOf("--base");
  let base = argBase > 0 ? process.argv[argBase + 1] : process.env.BASELINE_BASE;
  if (!base || /^0+$/.test(base)) {
    const mb = git("merge-base", "HEAD", "origin/next");
    base = ok(mb) ? mb.stdout.trim() : "HEAD";
  }
  if (!ok(git("rev-parse", "--verify", "--quiet", base + "^{commit}"))) {
    console.error(`check-baseline: base ${base} is not a commit here (shallow clone? fetch it first).`);
    process.exit(1);
  }

  const show = (path) => {
    const r = git("show", `${base}:${path}`);
    return ok(r) ? r.stdout : null;
  };
  const baseJson = show(FILE);
  const base_ = baseJson ? JSON.parse(baseJson) : {};
  const now = JSON.parse(readFileSync(join(ROOT, FILE), "utf8"));

  const renamedFrom = new Map();
  for (const line of git("diff", "--name-status", "-M", base).stdout.split("\n")) {
    const [status, from, to] = line.split("\t");
    if (status?.startsWith("R") && to) renamedFrom.set(to, from);
  }
  const baseConfig = show("eslint.config.mjs") ?? "";
  const config = readFileSync(join(ROOT, "eslint.config.mjs"), "utf8");
  const isNewRule = (rule) => config.includes(`"${rule}"`) && !baseConfig.includes(`"${rule}"`);

  const grew = baselineGrowth(base_, now, renamedFrom, isNewRule);
  if (grew.length === 0) process.exit(0);

  const short = base.length === 40 ? base.slice(0, 7) : base;
  console.error(
    `${FILE} grew compared with ${short}:\n` +
      grew.map((g) => `  ${g.file}  ${g.rule}: ${g.was} -> ${g.count}`).join("\n") +
      "\n\nThe baseline only shrinks. Fix the new violation in the code instead of recording it " +
      "(then `npm run lint:prune`). If the rule is wrong for this case, stop and tell the user why; " +
      "don't edit the baseline by hand.\n",
  );
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
