# Backlog

Personal backlog app (games, books, movies, expenses, trips). Next.js static export on GitHub Pages + Supabase (free tier; RLS is the only security layer), plus a remote MCP server as a Supabase Edge Function.

## Commands

- `npm run check`: typecheck + lint + unit tests. Run before calling work done (the Stop hook runs it too).
- `npm run verify [-- pages] [--db]`: drive the app in Chromium and screenshot it; see the `verify` skill. Required for UI changes.
- `npm run test:db`: RLS and schema tests against local Supabase (`npm run db:start` first; Docker).
- Schema change: `npx supabase migration new <name>`, `npm run db:reset`, `npm run db:types`, `npm run test:db`.
- `npm run dev:local`: dev server on local Supabase. Plain `npm run dev` has no database (production is blocked).
- `npm run lint:prune`: after fixing baselined lint violations, shrink `eslint-suppressions.json`.

## Enforced by tools (don't work around them)

Lint enforces the data-layer boundary (UI never imports supabase-js, `getSupabase` or the stores; storage goes through `lib/storage.ts`), no `any`, no `as unknown as`, no floating promises. Hooks lint each edit, ask before production-touching commands and `git push`, and block stopping while checks fail. If a rule seems wrong for a case, stop and say why; never add `eslint-disable`, casts or `any` to get past it. `eslint-suppressions.json` only shrinks (`npm run lint:baseline`, run by check, the Stop hook and CI).

## Judgment calls

- **Production needs the user's go-ahead**: migrations, `supabase db push`, MCP deploy, `npm run dev:prod`, anything with the production URL. Back up first with `scripts/backup-db.ps1` (it uses the login the user saved with `scripts/save-db-login.ps1`; never open that login or use it for anything else). Backups contain auth tokens: never copy them into the repo or anywhere shared.
- **RLS**: every new table gets RLS in the same migration, plus `tests/db` cases for owner, other user and anonymous. A policy change without a test isn't done.
- **Data access** goes through `lib/data/store.ts`, `lib/trips/store.ts` and `supabase/functions/_shared/backlog-tools.ts`. `_shared/` runs in Deno and Node: relative imports only.
- **Fix the cause.** A failing check means the code is wrong until shown otherwise; don't weaken tests, loosen types or skip pages to get green.
- `public/legacy` is dead code: no compatibility needed.
- Commit per reviewable step; never push or merge without the user's OK.

## Larger work: plan, then delegate

Small tasks (a bug fix, a few edits) skip this. For bigger work:

1. Write the plan in `docs/<TOPIC>_PLAN.md` (read the existing one for the area first). Expand a step just before delegating it: **Goal**, exact **Files**, concrete **Changes** (names, signatures, SQL), **Don't**, **Verify** commands. Mark **[opus]** steps that need judgement (RLS, migrations on production data, auth, anything destructive); the main session does those.
2. Delegate each other step to the `implementer` subagent with the plan path and step heading. Review its `git diff` against the step, fix slips or send it back, mark the step ✅ with the date, commit.
3. If the implementer says the plan is ambiguous, fix the plan, then re-delegate. Don't let it guess.

## When the user corrects you

If the user corrects you on something that could recur, propose a lint rule, test or hook that would catch it, instead of only apologizing. Prose in this file is the last resort.
