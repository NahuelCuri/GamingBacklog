# Ideas

Features to plan later. When one is picked up, give it a plan in `docs/<TOPIC>_PLAN.md` and remove it from here.

## Games: gifted and Family Sharing

Keep track of how a game is owned, beyond "bought":

- **Gifted:** who gave it, and when.
- **Family Sharing:** borrowed through a shared library (e.g. Steam Family), from whom. It can disappear if the owner leaves the family or the game is removed.

Open questions: a single "ownership" field (bought / gift / family share) plus a person, or separate fields? Should it show in filters and stats (for example, the value of a library excluding family-shared games)? Does the MCP need to read and set it? This needs a schema change (a column on games, with RLS unchanged since it's the owner's row) and a migration on production, so it needs the user's go-ahead and a backup.
