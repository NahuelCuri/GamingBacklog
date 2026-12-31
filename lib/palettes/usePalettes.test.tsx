// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { palettesKey } from "./sync";

const auth: { status: string; user: { id: string } | null } = { status: "loading", user: null };
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ ...auth }) }));
vi.mock("./usePaletteStore", () => ({ usePaletteStore: () => null }));

const { PaletteProvider, usePalettes } = await import("./usePalettes");

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function open(status: string, user: string | null) {
  Object.assign(auth, { status, user: user && { id: user } });
  return renderHook(() => usePalettes().choices.games, { wrapper: PaletteProvider });
}

it("opens in the last user's colours while the session is checked, not after signing out", () => {
  localStorage.setItem(palettesKey("ana"), JSON.stringify({ games: "pink" }));
  expect(open("loading", null).result.current).toBe("mint");
  cleanup();
  expect(open("signedIn", "ana").result.current).toBe("pink");
  cleanup();

  const page = open("loading", null);
  expect(page.result.current).toBe("pink");
  act(() => {
    Object.assign(auth, { status: "signedOut" });
    page.rerender();
  });
  expect(page.result.current).toBe("mint");
  cleanup();
  expect(open("loading", null).result.current).toBe("mint");
});
