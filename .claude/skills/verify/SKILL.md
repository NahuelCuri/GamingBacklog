---
name: verify
description: Check a UI change in a real browser the way a user would, before saying it works. Use after changing anything under app/, components/ or the client side of lib/, or when asked to verify, smoke-test or screenshot the app.
---

# Verify a change in the browser

Tests and types don't prove a page renders. Run the app and look at it.

## 1. Pick the mode

- **Default: `/dev/preview`, no database.** Every collection on its starter seed, in memory.
  Covers almost every UI change.
  ```
  npm run verify                 # all pages: home games books movies wines expenses trips (--db: no wines)
  npm run verify -- trips        # just the pages you touched
  npm run verify -- --path "/dev/preview/?c=books&keep"
  npm run verify -- --mobile     # 390x844, for layout changes
  ```
- **`--db`: the real app against the LOCAL Supabase stack**, signed in as a throwaway
  user (`verify@backlog.test`, recreated each run) that loads each starter set through
  the real data layer. Use it when the change touches auth, the stores, RLS or anything
  that reads or writes rows. Needs `npm run db:start` (Docker) first.
  ```
  npm run verify -- --db games
  ```
- Already running `npm run dev:local`? Add `--url http://localhost:3000` to reuse it.

Never point it at production: it refuses non-local `--url`s, starts its dev server without
production config, and aborts any request to `*.supabase.co`. Don't work around any of that.

## 2. Read the result

It exits 1 and lists, per page: uncaught exceptions, `console.error`s (hydration
warnings included), failed or 4xx/5xx requests to the app or local Supabase (with the
response body), a Next error overlay, or a blank page.

Fix the cause and run it again. Don't filter the check to get it green; if a failure
isn't caused by your change, tell the user which page and what it said.

## 3. Look at the screenshots

A clean run only means nothing errored. Open the PNGs for the pages you changed in
`verify-output/` (Read the file) and check that the change is actually there and looks
right. `report.json` holds every problem; `next-dev.log` holds the server's output.

When reporting back, say which pages and mode you verified and what you looked at.
