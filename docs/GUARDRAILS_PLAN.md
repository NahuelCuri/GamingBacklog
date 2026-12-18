# Guardrails plan

Make correctness come from checks (types, lint, tests, hooks) rather than prose.
Branch `tooling/guardrails`, one commit per item. Items are **[opus]** unless noted:
they set the rules the implementer later works under.

Decisions (2026-12-15): prod opt-in guard first; baseline existing violations but fix
the 3 component → Supabase leaks; Playwright with /dev/preview as the default verify
target; CI gets typecheck, boundary checks and `test:db` now.

## Items

1. ✅ 2026-12-15 **2.1 Prod opt-in guard.** `lib/supabase.ts` `prodBlocked()`: a dev
   server refuses a non-local Supabase URL unless `NEXT_PUBLIC_BACKLOG_ALLOW_PROD=1`
   (`npm run dev:prod`). `scripts/preview.mjs` refuses a production-configured build
   unless `BACKLOG_ALLOW_PROD=1`. `launch.json` lists `dev:local` first.
2. ✅ 2026-12-15 **Minimal hooks.** Per-edit ESLint on the changed file; pre-Bash guard that asks
   before production-touching commands. Per-edit ESLint takes ~4.2s (config load);
   accepted, no time budget. If it gets slow, add ESLint `--cache` to full runs.
3. ✅ 2026-12-15 **2.2 Typed Supabase client.** `SupabaseClient<Database>` in the app; a `test:db`
   check that `lib/db/types.ts` matches the migrations. Stop for review.
4. ✅ 2026-12-15 **2.3 Type-aware ESLint rules** (floating/misused promises, await-thenable, switch exhaustiveness, no `any`, no `as unknown as` outside tests). 21 existing violations in `eslint-suppressions.json`; `npm run lint:prune` after cleanup. Next's build-time lint is off (its API ignores suppressions); `npm run lint` is the one lint path. Per-file lint ~8.5s with type info.
5. ✅ 2026-12-15 **2.4 Boundary rules.** UI/config may not import `@supabase/supabase-js`, `getSupabase`,
   the `supabase*Store` factories or rows.ts mapping (DATA_LAYER list in eslint.config.mjs);
   `_shared/` imports only siblings; `localStorage` only via `lib/storage.ts` (22 call sites
   baselined). Leaks fixed: admin usage → `lib/admin.ts` `fetchAdminUsage`, OAuth calls →
   `lib/oauth.ts`, export store → `storeFor()` in `lib/data/useStore.ts`. `.claude/worktrees`
   excluded from vitest/tsc/eslint.
6. ~~2.5 i18n check script~~ dropped 2026-12-16: the EN/ES translation will be removed (no Spanish users).
7. ✅ 2026-12-16 **2.6 Housekeeping.** `npm run typecheck`; `npm run check` (typecheck + lint + tests, ~35s).
   Deleted `supabase/goals.sql` and `trips_sharing*.sql` (all in the `remote_schema` baseline
   migration); `tests/repo-layout.test.ts` rejects new loose `.sql` outside migrations/snippets.
8. ✅ 2026-12-16 **CI**: `typecheck` added to the build job (lint already carries the boundary rules); new `db` job runs `test:db` on a local Supabase stack (services the suite doesn't use skipped, ~13s start), and deploy needs it. Workflow also runs on PRs into `main`/`next` (deploy stays `main`-push only). Verified locally with the same `supabase start -x …`: 109/109.
9. ✅ 2026-12-16 **Stop hook** (`.claude/hooks/stop-check.mjs`): when uncommitted non-Markdown work exists, runs `tsc --noEmit`, the full unit suite and ESLint on changed code files in parallel (~17s); exit 2 sends failures back. Full suite instead of `vitest related` because `tests/repo-layout.test.ts` watches the repo, not an import graph; ESLint here catches files changed via Bash. Skips work identical to the last passing state (~1s). Loop guard: after 3 blocked stops it lets the agent stop and warns the user. Proven on a sed-injected type error + loose `.sql`.
10. ✅ 2026-12-16 **Phase 4: `npm run verify`** (`scripts/verify.mjs`, Playwright/Chromium) + `.claude/skills/verify`. Default drives every `/dev/preview` page (~30s incl. dev server); `--db` signs a recreated local test user in and loads each starter set through the real data layer. Fails on exceptions, console errors, 4xx/5xx (with body), the Next overlay or a blank page; screenshots + report in `verify-output/`. Production can't be reached: no prod config, local-only `--url`, browser aborts `*.supabase.co`. Proven on an injected render crash. **Found on first `--db` run:** a new user can't add wines (RLS 403): nothing creates a cellar for them; see Open issues.
11. ✅ 2026-12-16 **Phase 5: CLAUDE.md** rewritten (37 lines): exact commands, what tools enforce (so they aren't fought), judgment calls (production go-ahead, RLS + tests per table, data access, fix the cause, planned removals, ask before push), the plan/implementer workflow condensed, and the correction rule.

## Open issues

- **Wines for new users:** a new account can't add wines (no cellar → RLS 403). Not fixing: wines was never used and will be removed (user, 2026-12-16). `--db` verify skips wines.
