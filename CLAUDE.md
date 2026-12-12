# Backlog

Personal backlog app (games, books, movies, wines, expenses, trips). Next.js + Supabase (free tier), plus a remote MCP server as a Supabase Edge Function.

- Data access goes through `lib/data/store.ts`, `lib/trips/store.ts` and `supabase/functions/_shared/backlog-tools.ts`.
- Checks: `npm run lint`, `npm test`, `npm run build`. Local DB: `npm run db:start`, then `npm run db:types` after a schema change.
- Plans live in `docs/*_PLAN.md`. Read the relevant one before touching that area.

## Workflow: plan with Opus, implement with a subagent

Work larger than a few edits goes in two phases.

### 1. Plan (main session, Opus)

Write or extend a plan in `docs/<TOPIC>_PLAN.md`. Expand a step to this level just before delegating it, not all steps up front. Each step must stand on its own, because the implementer starts with no memory of this conversation. A step has:

- **Goal**: one sentence.
- **Files**: exact paths to create or change.
- **Changes**: what to do in each file, concretely: function names, signatures, columns, SQL. Decisions are made here, not left to the implementer.
- **Don't**: anything out of scope or tempting but wrong.
- **Verify**: the commands to run and what passing looks like.

Mark a step **[opus]** when it needs judgement the plan can't pin down (RLS policies, migrations against production data, auth, anything destructive). The main session does those itself.

### 2. Implement (`implementer` subagent, Sonnet)

For each step not marked [opus], in order:

1. Delegate it to the `implementer` subagent, passing the plan path and the step heading.
2. When it returns, review its diff (`git diff`) against the step. Fix small slips yourself; send real misses back to it with what is wrong.
3. Mark the step ✅ with the date in the plan, then commit (one commit per step).

If the implementer reports the plan is ambiguous or wrong, fix the plan first, then re-delegate. Don't let it guess.

Small tasks (a bug fix, a few edits, a question) skip all of this: do them directly.

## Rules

- Never run migrations against the production database, `supabase db push`, or the MCP deploy without the user's go-ahead. Back up first with `scripts/backup-db.ps1`.
- `public/legacy` is dead code; no compatibility needed.
