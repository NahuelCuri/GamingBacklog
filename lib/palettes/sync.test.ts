// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PALETTE } from "@/config/palettes";
import type { PaletteChoices, PaletteStore } from "./store";
import { lastPaletteUser, paletteSync, palettesKey } from "./sync";

interface Deferred<T> {
  resolve(v: T): void;
  reject(e: Error): void;
}

/** A store whose requests stay open until the test settles them. */
function fakeStore() {
  const loads: Deferred<PaletteChoices>[] = [];
  const saves: (Deferred<void> & { changes: Partial<PaletteChoices> })[] = [];
  const store: PaletteStore = {
    load: () => new Promise((resolve, reject) => loads.push({ resolve, reject })),
    save: (changes) => new Promise((resolve, reject) => saves.push({ changes, resolve, reject })),
  };
  return { store, loads, saves };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const choices = (over: Partial<PaletteChoices>): PaletteChoices => ({ ...DEFAULT_PALETTE, ...over });
const key = palettesKey("ana");
const copy = () => JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
const setCopy = (v: unknown) => localStorage.setItem(key, JSON.stringify(v));
const otherTab = () => window.dispatchEvent(new StorageEvent("storage", { key }));

const stops: (() => void)[] = [];
beforeEach(() => localStorage.clear());
afterEach(() => stops.splice(0).forEach((stop) => stop()));

function started() {
  const fake = fakeStore();
  const sync = paletteSync("ana", fake.store);
  const stop = sync.start();
  stops.push(stop);
  return { ...fake, sync, stop };
}

describe("paletteSync", () => {
  it("shows the device copy first, then the account's values, and updates the copy", async () => {
    setCopy({ games: "pink" });
    const { sync, loads } = started();
    expect(sync.get().choices).toEqual(choices({ games: "pink" }));
    expect(sync.get()).toBe(sync.get());
    loads[0].resolve(choices({ books: "gold" }));
    await tick();
    expect(sync.get().choices).toEqual(choices({ books: "gold" }));
    expect(copy()).toEqual(choices({ books: "gold" }));
  });

  it("ignores what it can't read in the copy", () => {
    localStorage.setItem(key, "{not json");
    expect(paletteSync("ana", null).get().choices).toEqual(DEFAULT_PALETTE);
    setCopy({ games: "chartreuse", podcasts: "pink", movies: "gold" });
    expect(paletteSync("ana", null).get().choices).toEqual(choices({ movies: "gold" }));
  });

  it("keeps the copy, without an error, when the load fails", async () => {
    setCopy({ games: "pink" });
    const { sync, loads } = started();
    loads[0].reject(new Error("offline"));
    await tick();
    expect(sync.get()).toEqual({ choices: choices({ games: "pink" }), error: false });
  });

  it("keeps a pick made before the load finishes, and saves only that", async () => {
    const { sync, loads, saves } = started();
    sync.choose({ games: "pink" });
    await tick();
    expect(saves).toHaveLength(0);
    loads[0].resolve(choices({ books: "gold" }));
    await tick();
    expect(sync.get().choices).toEqual(choices({ games: "pink", books: "gold" }));
    expect(saves.map((s) => s.changes)).toEqual([{ games: "pink" }]);
  });

  it("ends on the last of two quick picks, saving one at a time", async () => {
    const { sync, loads, saves } = started();
    loads[0].resolve(DEFAULT_PALETTE);
    await tick();
    sync.choose({ games: "pink" });
    await tick();
    sync.choose({ games: "gold" });
    await tick();
    expect(saves).toHaveLength(1);
    saves[0].resolve();
    await tick();
    expect(sync.get().choices.games).toBe("gold");
    expect(saves.map((s) => s.changes)).toEqual([{ games: "pink" }, { games: "gold" }]);
    saves[1].resolve();
    await tick();
    expect(sync.get()).toEqual({ choices: choices({ games: "gold" }), error: false });
    expect(saves).toHaveLength(2);
  });

  it("goes back after a failed save, until the next pick", async () => {
    const { sync, loads, saves } = started();
    loads[0].resolve(choices({ books: "gold" }));
    await tick();
    sync.choose({ games: "pink", movies: "teal" });
    await tick();
    saves[0].reject(new Error("offline"));
    await tick();
    // Half of it went through.
    loads[1].resolve(choices({ books: "gold", games: "pink" }));
    await tick();
    expect(sync.get()).toEqual({ choices: choices({ books: "gold", games: "pink" }), error: true });
    expect(copy()).toEqual(choices({ books: "gold", games: "pink" }));
    sync.choose({ trips: "sky" });
    expect(sync.get().error).toBe(false);
    await tick();
    expect(saves[1].changes).toEqual({ trips: "sky" });
  });

  it("goes back to what it had when the reload fails too", async () => {
    const { sync, loads, saves } = started();
    loads[0].resolve(choices({ books: "gold" }));
    await tick();
    sync.choose({ games: "pink" });
    await tick();
    saves[0].reject(new Error("offline"));
    await tick();
    loads[1].reject(new Error("offline"));
    await tick();
    expect(sync.get()).toEqual({ choices: choices({ books: "gold" }), error: true });
    expect(copy()).toEqual(choices({ books: "gold" }));
  });

  it("follows another tab, ignoring a removed copy", () => {
    const { sync } = started();
    let calls = 0;
    sync.subscribe(() => calls++);
    setCopy({ games: "pink" });
    otherTab();
    expect(sync.get().choices).toEqual(choices({ games: "pink" }));
    expect(copy()).toEqual({ games: "pink" });
    localStorage.removeItem(key);
    otherTab();
    expect(sync.get().choices).toEqual(choices({ games: "pink" }));
    expect(calls).toBe(1);
  });

  it("touches no storage without a user", () => {
    const sync = paletteSync(null, null);
    stops.push(sync.start());
    sync.choose({ games: "pink" });
    expect(sync.get().choices.games).toBe("pink");
    expect(localStorage.length).toBe(0);
  });

  it("remembers the last user until sign-out", () => {
    const { stop } = started();
    stop();
    expect(lastPaletteUser()).toBe("ana");
    stops.push(paletteSync(null, null).start());
    expect(lastPaletteUser()).toBeNull();
  });

  it("can start again after stopping", async () => {
    const { sync, stop, loads } = started();
    stop();
    stops.push(sync.start());
    loads[1].resolve(choices({ games: "pink" }));
    await tick();
    loads[0].resolve(choices({ games: "gold" }));
    await tick();
    expect(sync.get().choices.games).toBe("pink");
    setCopy({ games: "sky" });
    otherTab();
    expect(sync.get().choices.games).toBe("sky");
  });
});
