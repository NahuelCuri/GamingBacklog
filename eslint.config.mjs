import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

// Existing violations live in eslint-suppressions.json (ESLint bulk suppressions):
// new code must pass every rule, old code is cleaned up over time. After fixing
// baselined code, run `npm run lint:prune` so the count can't creep back up.
// Never add to the baseline to get a change through; fix the code.

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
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
    ],
  },
];

export default eslintConfig;
