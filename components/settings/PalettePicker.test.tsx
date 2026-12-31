// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIBRARY_KEYS } from "@/config/libraries";
import { DEFAULT_PALETTE } from "@/config/palettes";
import type { PaletteStore } from "@/lib/palettes/store";
import { saveVisibleLibs, seenKey } from "@/lib/prefs";

// ---- mocks: router, auth and the palette store
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/settings/" }));
const auth = { status: "signedIn" as const, user: { id: "someone", email: "me@example.com" } };
vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));
const save = vi.fn<PaletteStore["save"]>();
const store: PaletteStore = { load: async () => ({ ...DEFAULT_PALETTE }), save };
vi.mock("@/lib/palettes/usePaletteStore", () => ({ usePaletteStore: () => store }));

const { ShellProvider } = await import("@/components/shell/ShellProvider");
const { PaletteProvider } = await import("@/lib/palettes/usePalettes");
const { PalettePicker } = await import("./PalettePicker");

const renderPicker = async () => {
  render(
    <PaletteProvider>
      <ShellProvider>
        <PalettePicker />
      </ShellProvider>
    </PaletteProvider>,
  );
  await act(async () => {});
};

beforeEach(() => {
  localStorage.clear();
  save.mockReset();
  save.mockResolvedValue();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(cleanup);

const group = (library: string) => within(screen.getByRole("radiogroup", { name: `${library} palette` }));
const radio = (library: string, name: string) => group(library).getByRole("radio", { name });
const checked = (library: string) => group(library).getByRole("radio", { checked: true }).getAttribute("aria-label");
const button = (name: string) => screen.getByRole("button", { name });
const disabled = (name: string) => button(name).getAttribute("aria-disabled") === "true";
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const press = (el: HTMLElement, k: string) => act(async () => void fireEvent.keyDown(el, { key: k }));

describe("palette picker", () => {
  it("has a group per visible library", async () => {
    saveVisibleLibs("someone", ["games", "trips"]);
    localStorage.setItem(seenKey("someone"), JSON.stringify([...LIBRARY_KEYS, "trips:open"]));
    await renderPicker();
    expect(screen.getAllByRole("radiogroup").map((g) => g.getAttribute("aria-label"))).toEqual(["Games palette", "Trips palette"]);
  });

  it("checks and saves what was clicked", async () => {
    await renderPicker();
    expect(checked("Games")).toBe("Mint");
    await click(radio("Games", "Pink"));
    expect(checked("Games")).toBe("Pink");
    expect(checked("Books")).toBe("Sand");
    expect(save).toHaveBeenCalledWith({ games: "pink" });
  });

  it("moves with the arrows, wrapping, with one tab stop", async () => {
    await renderPicker();
    await press(radio("Games", "Mint"), "ArrowLeft");
    expect(checked("Games")).toBe("Graphite");
    expect(document.activeElement).toBe(radio("Games", "Graphite"));
    await press(radio("Games", "Graphite"), "ArrowDown");
    expect(checked("Games")).toBe("Mint");
    await press(radio("Games", "Mint"), "ArrowRight");
    expect(checked("Games")).toBe("Sand");
    await press(radio("Games", "Sand"), "ArrowUp");
    expect(checked("Games")).toBe("Mint");
    expect(group("Games").getAllByRole("radio").filter((r) => r.tabIndex === 0)).toEqual([radio("Games", "Mint")]);
  });

  it("applies one palette to all and resets", async () => {
    await renderPicker();
    expect(disabled("Reset colours")).toBe(true);
    await click(button("Reset colours"));
    expect(save).not.toHaveBeenCalled();

    await click(button("Apply to all: Games colours"));
    for (const library of ["Games", "Books", "Movies", "Expenses", "Trips"]) expect(checked(library)).toBe("Mint");
    expect(disabled("Apply to all: Games colours")).toBe(true);
    expect(disabled("Apply to all: Books colours")).toBe(true);
    expect(disabled("Reset colours")).toBe(false);
    await click(button("Apply to all: Books colours"));
    expect(save).toHaveBeenCalledTimes(1);

    await click(button("Reset colours"));
    expect(checked("Books")).toBe("Sand");
    expect(disabled("Reset colours")).toBe(true);
    expect(disabled("Apply to all: Games colours")).toBe(false);
    expect(save).toHaveBeenLastCalledWith(DEFAULT_PALETTE);
  });

  it("says so and goes back when saving fails", async () => {
    save.mockRejectedValue(new Error("offline"));
    await renderPicker();
    expect(screen.queryByRole("alert")).toBeNull();
    await click(radio("Games", "Pink"));
    expect(screen.getByRole("alert").textContent).toContain("Couldn't save your colours");
    expect(checked("Games")).toBe("Mint");
  });
});
