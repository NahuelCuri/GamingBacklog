// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LibraryKey } from "@/config/libraries";
import { useCollectionTheme } from "./useCollectionTheme";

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
});
