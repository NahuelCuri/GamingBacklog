// PreToolUse hook (shell, terminal and file tools): makes the user confirm commands
// that touch production, publish, or opt in to production data. The agent can't
// approve these itself; the reason shown says what is at stake.
// The saved production login is refused outright: only the scripts may open it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {}
const cmd = String(input.tool_input?.command ?? "");

function decide(permissionDecision, why) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason: `guard-bash: ${why}` },
    }),
  );
  process.exit(0);
}

const { file_path, path, glob } = input.tool_input ?? {};
if (/\.dpapi\b|(^|[\\/\s"'])\.backlog\b|\$ProdDbFile\b|\bSet-PgLogin\b/im.test([cmd, file_path, path, glob].join("\n"))) {
  decide("deny", "The saved production login is off limits. Run scripts/backup-db.ps1, which uses it without showing it.");
}

/** Newest backup folder (Documents\Backups\backlog\yyyy-MM-dd_HHmm) and its age in days. */
function newestBackup() {
  const dir = join(homedir(), "Documents", "Backups", "backlog");
  if (!existsSync(dir)) return "no backups found";
  const names = readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(n)).sort();
  if (!names.length) return "no backups found";
  const last = names.at(-1);
  // Folder names are local dates; compare local midnights (a UTC parse is off by one at night).
  const [y, m, d] = last.slice(0, 10).split("-").map(Number);
  const today = new Date();
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(y, m - 1, d)) / 86_400_000);
  return `newest backup ${last} (${days} day${days === 1 ? "" : "s"} old)`;
}

const RULES = [
  {
    re: /\bsupabase\s+(db\s+(push|reset\s+.*--linked|dump)|migration\s+(repair|up)|link|secrets|functions\s+deploy|projects|config\s+push)\b|--linked\b|--db-url\b/i,
    why: () =>
      `Touches the production Supabase project. Needs the user's go-ahead; ${newestBackup()}. ` +
      "Back up first with scripts/backup-db.ps1.",
  },
  { re: /\b(psql|pg_dump|pg_restore)\b.*(supabase\.(co|com)|pooler)/i, why: () => "Connects to the production database." },
  { re: /\bgit\s+push\b/i, why: () => "Publishes commits (main deploys to GitHub Pages)." },
  { re: /\bdev:prod\b|BACKLOG_ALLOW_PROD/i, why: () => "Opts in to production data from a local server; only the user decides that." },
  { re: /\bgh\s+(pr\s+(merge|create)|release|workflow\s+run)\b/i, why: () => "Acts on GitHub on the user's behalf." },
];

const hit = RULES.find((r) => r.re.test(cmd));
if (hit) decide("ask", hit.why());
