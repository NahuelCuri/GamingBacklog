// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIBRARY_KEYS } from "@/config/libraries";
import { validateCredentials } from "./auth";
import { libsKey, loadVisibleLibs, saveVisibleLibs, seenKey, toggleLib } from "./prefs";

function given(init: Record<string, string>) {
  for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v);
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("library visibility (legacy keys, legacy rules)", () => {
  const uid = "user-1";
  /** What "seen" holds once trips is open to everyone. */
  const SEEN = JSON.stringify([...LIBRARY_KEYS, "trips:open"]);

  it("uses the legacy key names", () => {
    expect(libsKey(uid)).toBe("backlog:libs:user-1");
    expect(seenKey(null)).toBe("backlog:libsSeen:anon");
  });

  it("shows everything to a new user and records what exists", () => {
    expect(loadVisibleLibs(uid)).toEqual(LIBRARY_KEYS);
    expect(localStorage.getItem(seenKey(uid))).toEqual(SEEN);
  });

  it("keeps hidden libraries hidden", () => {
    given({ [libsKey(uid)]: '["games","books"]', [seenKey(uid)]: SEEN });
    expect(loadVisibleLibs(uid)).toEqual(["games", "books"]);
  });

  it("shows libraries added since the user last saved", () => {
    given({ [libsKey(uid)]: '["games"]', [seenKey(uid)]: '["games","books","wines"]' });
    expect(loadVisibleLibs(uid)).toEqual(["games", "movies", "expenses", "trips"]);
  });

  it("shows trips once now that everyone has it, then respects hiding it", () => {
    // Saved while trips was members-only: "seen" listed it but it was never on offer.
    given({ [libsKey(uid)]: '["games"]', [seenKey(uid)]: JSON.stringify(LIBRARY_KEYS) });
    expect(loadVisibleLibs(uid)).toEqual(["games", "trips"]);
    saveVisibleLibs(uid, ["games"]);
    expect(loadVisibleLibs(uid)).toEqual(["games"]);
  });

  it("treats malformed or throwing storage as unset", () => {
    given({ [libsKey(uid)]: "{oops" });
    expect(loadVisibleLibs(uid)).toEqual(LIBRARY_KEYS);
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(loadVisibleLibs(uid)).toEqual(LIBRARY_KEYS);
    expect(() => saveVisibleLibs(uid, ["games"])).not.toThrow();
  });

  it("toggles in picker order and never hides the last library", () => {
    expect(toggleLib(["games", "movies"], "books")).toEqual(["games", "books", "movies"]);
    expect(toggleLib(["games", "movies"], "movies")).toEqual(["games"]);
    expect(toggleLib(["games"], "games")).toBeNull();
  });
});

describe("validateCredentials", () => {
  it("matches the legacy messages", () => {
    expect(validateCredentials("", "secret1")).toBe("Enter your email and password.");
    expect(validateCredentials("a@b.c", "")).toBe("Enter your email and password.");
    expect(validateCredentials("a@b.c", "12345")).toBe("Password must be at least 6 characters.");
    expect(validateCredentials("a@b.c", "123456")).toBeNull();
  });
});
