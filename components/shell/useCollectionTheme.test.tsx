// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryKey } from "@/config/libraries";
import { PaletteProvider, usePalettes } from "@/lib/palettes/usePalettes";
import { useCollectionTheme } from "./useCollectionTheme";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/palettes/usePaletteStore", () => ({ usePaletteStore: () => null }));

afterEach(cleanup);

describe("useCollectionTheme", () => {
  const { dataset } = document.documentElement;
  const mount = () => renderHook((key: LibraryKey) => useCollectionTheme(key), { initialProps: "games" });

  it("sets the library and its palette", () => {
    mount();
    expect(dataset.collection).toBe("games");
    expect(dataset.palette).toBe("mint");
  });

  it("switches when the key changes", () => {
    const { rerender } = mount();
    rerender("trips");
    expect(dataset.collection).toBe("trips");
    expect(dataset.palette).toBe("teal");
  });

  it("clears both on unmount", () => {
    const { unmount } = mount();
    unmount();
    expect(dataset.collection).toBeUndefined();
    expect(dataset.palette).toBeUndefined();
  });

  it("follows a change of palette while mounted", () => {
    const { result } = renderHook(
      () => {
        useCollectionTheme("games");
        return usePalettes().choose;
      },
      { wrapper: PaletteProvider },
    );
    act(() => result.current({ games: "pink" }));
    expect(dataset.collection).toBe("games");
    expect(dataset.palette).toBe("pink");
  });
});
