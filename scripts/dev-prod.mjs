// `npm run dev:prod`: Next dev server against the production Supabase project.
// Plain `npm run dev` refuses production (lib/supabase.ts, prodBlocked); this is
// the user's explicit opt-in. Agents use `npm run dev:local` or /dev/preview.
import { spawn } from "node:child_process";

console.warn("⚠ dev:prod — this dev server reads and writes the PRODUCTION database.");
const env = { ...process.env, NEXT_PUBLIC_BACKLOG_ALLOW_PROD: "1" };
const child = spawn(["npx", "next", "dev", ...process.argv.slice(2)].join(" "), { env, stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 0));
