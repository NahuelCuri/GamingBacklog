import { describe, expect, it } from "vitest";
import { isLocalUrl, prodBlocked } from "./supabase";

const PROD = "https://abcd.supabase.co";
const LOCAL = "http://127.0.0.1:54321";

describe("prodBlocked", () => {
  it("blocks production from a dev server unless the user opted in", () => {
    expect(prodBlocked(PROD, true, false)).toBe(true);
    expect(prodBlocked(PROD, true, true)).toBe(false);
  });

  it("never blocks the local stack, production builds or a missing URL", () => {
    expect(prodBlocked(LOCAL, true, false)).toBe(false);
    expect(prodBlocked("http://localhost:54321", true, false)).toBe(false);
    expect(prodBlocked(PROD, false, false)).toBe(false);
    expect(prodBlocked(undefined, true, false)).toBe(false);
  });

  it("treats a malformed or lookalike URL as remote", () => {
    expect(isLocalUrl("not a url")).toBe(false);
    expect(isLocalUrl("https://localhost.evil.com")).toBe(false);
    expect(isLocalUrl("http://app.localhost:3000")).toBe(true);
  });
});
