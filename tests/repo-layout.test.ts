// Repository layout rules that a linter can't see.
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("repo layout", () => {
  it("schema changes live in supabase/migrations, not loose .sql files", () => {
    // seed.sql is the local seed (supabase/config.jsonc); snippets/ holds ad-hoc queries.
    const loose = readdirSync("supabase").filter((f) => f.endsWith(".sql") && f !== "seed.sql");
    expect(
      loose,
      "Write schema changes as a migration (`npx supabase migration new <name>`), and run ad-hoc queries from supabase/snippets/",
    ).toEqual([]);
  });
});
