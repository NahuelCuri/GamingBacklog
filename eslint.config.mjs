import { dirname } from "path";
import { fileURLToPath } from "url";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Existing violations live in eslint-suppressions.json (ESLint bulk suppressions):
// new code must pass every rule, old code is cleaned up over time. After fixing
// baselined code, run `npm run lint:prune` so the count can't creep back up.
// Never add to the baseline to get a change through; fix the code.

// Files allowed to talk to Supabase. Everything else calls functions exported from these.
const DATA_LAYER = [
  "lib/supabase.ts",
  "lib/auth.tsx",
  "lib/oauth.ts",
  "lib/admin.ts",
  "lib/goals.ts",
  "lib/hooks/useGoals.ts",
  "lib/data/**",
  "lib/trips/store.ts",
  "lib/trips/useTrips.ts",
  "lib/sharing/**",
  "lib/palettes/**",
];
const DATA_LAYER_MSG =
  "UI code must not call Supabase directly. Add or reuse a function in the data layer (lib/data/store.ts, " +
  "lib/trips/store.ts, lib/goals.ts, lib/auth.tsx, lib/oauth.ts, lib/admin.ts) and call that. " +
  "Don't work around this by passing the client in from elsewhere.";
const STORE_MSG =
  "Get stores through the data layer (storeFor/useStore in lib/data/useStore.ts, useTrips, useGoals, useSharingStore, useProfileReader), " +
  "which pick the signed-in user and the right client.";
// Flags `eslint-disable*` comments that switch off react-hooks/exhaustive-deps.
const noExhaustiveDepsDisable = {
  meta: {
    type: "problem",
    messages: {
      banned:
        "Don't silence react-hooks/exhaustive-deps: a missing dependency means the effect reads stale values. " +
        "List the dependency; if that re-runs too often, stabilise it (useCallback/useMemo, " +
        "useEffectEvent for values the effect reads but shouldn't re-run on, or move the logic into the " +
        "effect or an event handler).",
    },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (/^\s*eslint-disable(-next-line|-line)?\b[^\n]*react-hooks\/exhaustive-deps/.test(comment.value)) {
            context.report({ loc: comment.loc, messageId: "banned" });
          }
        }
      },
    };
  },
};

const STORAGE_MSG =
  "Use lib/storage.ts (readString/writeString/readJSON/writeJSON/removeKey/keys, readSessionString/writeSessionString, storageAvailable): " +
  "storage can throw and stored values can be " +
  "malformed. Don't wrap localStorage in your own try/catch. User data belongs in Supabase, not here.";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // `_`-prefixed names mark intentionally unused bindings (e.g. omitting keys via rest)
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Type-aware rules: they need the TypeScript program, so only files in tsconfig.
    files: ["**/*.ts", "**/*.tsx"],
    ignores: ["supabase/functions/*/index.ts"], // Deno entry points, outside tsconfig
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: __dirname },
    },
    rules: {
      // Every store call is async: an un-awaited promise loses a write or its error silently.
      // Await it, return it, or mark a deliberate fire-and-forget with `void` and handle errors inside.
      "@typescript-eslint/no-floating-promises": "error",
      // An async function where a sync callback is expected (forEach, a boolean check) runs unawaited.
      // Async JSX handlers (onClick={async…}) are fine in React, so attributes are allowed.
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/await-thenable": "error",
      // A new status, kind or role must be handled everywhere it is switched on.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true, requireDefaultForNonUnion: false },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']",
          message:
            "`as unknown as T` turns off type checking. Fix the type at its source: type the function, narrow with a guard, " +
            "or validate external data. Data from rows.ts goes through asInsert() in lib/supabase.ts.",
        },
      ],
    },
  },
  {
    // Tests build partial fakes on purpose.
    files: ["**/*.test.ts", "**/*.test.tsx", "tests/**"],
    rules: { "no-restricted-syntax": "off" },
  },
  // ------------------------------------------------------------ boundaries
  {
    // UI and config never reach Supabase directly: the data layer owns queries,
    // auth calls, RLS-aware scoping and error handling.
    files: ["app/**", "components/**", "lib/**", "config/**"],
    ignores: [...DATA_LAYER, "**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@supabase/supabase-js", message: DATA_LAYER_MSG },
            { name: "@/lib/supabase", importNames: ["getSupabase"], message: DATA_LAYER_MSG },
            { name: "@/lib/data/store", importNames: ["supabaseStore"], message: STORE_MSG },
            { name: "@/lib/trips/store", importNames: ["supabaseTripStore"], message: STORE_MSG },
            { name: "@/lib/goals", importNames: ["supabaseGoalStore"], message: STORE_MSG },
            { name: "@/lib/sharing/store", importNames: ["supabaseSharingStore", "supabaseProfileReader"], message: STORE_MSG },
            { name: "@/lib/palettes/store", importNames: ["supabasePaletteStore"], message: STORE_MSG },
            {
              // Its vocabularies (LANGUAGE_CODES, PLATFORMS…) are fine anywhere; the row mapping is the stores' job.
              name: "@/supabase/functions/_shared/rows",
              importNames: ["toObj", "fromObj", "selectList", "columnOf", "loadPlatforms", "SPECS", "splitByVisibility"],
              message: "Only the stores map rows <-> objects. " + DATA_LAYER_MSG,
            },
          ],
        },
      ],
    },
  },
  {
    // Shared by the Next app, the Node MCP server and the Deno Edge Function:
    // Deno resolves only relative files that ship with the function.
    files: ["supabase/functions/_shared/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?!\\./[^/]+$)",
              message:
                "supabase/functions/_shared must import only sibling files (./x.ts): Deno can't resolve @/ paths or npm packages here. " +
                "Pass what you need in as a parameter (as `Rows` is) instead.",
            },
          ],
        },
      ],
    },
  },
  {
    // Storage throws in private mode and stored values go stale: lib/storage.ts handles both.
    files: ["app/**", "components/**", "lib/**", "config/**"],
    // lib/theme.ts is allowed on purpose: themeInitScript is an inline <head> string that runs
    // before any bundle loads, so it can't import lib/storage.ts; readTheme/applyTheme sit next to
    // it and use the same raw calls so the key and values visibly match.
    ignores: ["lib/storage.ts", "lib/theme.ts", "**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "localStorage", message: STORAGE_MSG },
        { name: "sessionStorage", message: STORAGE_MSG },
      ],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "localStorage", message: STORAGE_MSG },
        { object: "window", property: "sessionStorage", message: STORAGE_MSG },
      ],
    },
  },
  {
    // React Compiler rules that eslint-plugin-react-hooks v7 (Next 16) turned on. Code written
    // before them is baselined in eslint-suppressions.json; new code must pass them.
    rules: {
      "react-hooks/refs": "error",
      "react-hooks/set-state-in-effect": "error",
      "react-hooks/preserve-manual-memoization": "error",
    },
  },
  {
    // Silencing exhaustive-deps hides stale-closure bugs. Existing ones are baselined
    // in eslint-suppressions.json; new code fixes the dependency list instead.
    plugins: { local: { rules: { "no-exhaustive-deps-disable": noExhaustiveDepsDisable } } },
    rules: { "local/no-exhaustive-deps-disable": "error" },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".next-*/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "public/legacy/**",
      "brag-output/**",
      ".claude/worktrees/**",
    ],
  },
];

export default eslintConfig;
