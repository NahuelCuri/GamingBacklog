// `npm run dev:local`: Next dev server against the local Supabase stack
// (`npm run db:start` first). Variables already in the environment win over
// .env.local, so production stays the default for plain `npm run dev`.
import { execSync, spawn } from "node:child_process";

let status;
try {
  status = JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
} catch {
  console.error("Local Supabase is not running. Start it with: npm run db:start");
  process.exit(1);
}

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
};
console.log(`Using local Supabase at ${status.API_URL} (Studio: ${status.STUDIO_URL})`);

const child = spawn(["npx", "next", "dev", ...process.argv.slice(2)].join(" "), { env, stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 0));
