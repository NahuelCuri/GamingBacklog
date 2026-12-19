// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { memorySharingStore, type MemorySharingState, type ShareableField } from "@/lib/sharing/store";
import { CardEditor } from "./CardEditor";

afterEach(cleanup);

const f = (field: string, locked = false): ShareableField => ({ field, key: field, locked, defaultFriends: true, defaultPublic: false });
const fields = [f("title", true), f("status", true), f("score"), f("hours")];

const items: Item[] = [
  { id: "g1", title: "Secret", status: "playing", visibility: "private" },
  { id: "g2", title: "Zed", status: "playing", visibility: "friends" },
  { id: "g3", title: "Alpha", status: "playing", visibility: "public" },
];

function setup(init: Partial<MemorySharingState> = {}, rulesFriends = ["score", "hours"], list = items, onSaved?: () => void) {
  const store = memorySharingStore(init);
  render(<CardEditor store={store} c="games" cfg={COLLECTIONS.games} items={list} fields={fields} rulesFriends={rulesFriends} onSaved={onSaved} />);
  return store;
}

const box = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const ticked = () => screen.getAllByRole<HTMLInputElement>("checkbox").filter((b) => b.checked).map((b) => b.closest("label")?.textContent);
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save card" });

describe("CardEditor", () => {
  it("ticks the default stats while nothing is saved, and Save is disabled", async () => {
    setup();
    await screen.findByText("Stats on your card");
    expect(ticked()).toEqual(["Played", "Playing", "Avg score"]);
    expect(saveButton().disabled).toBe(true);
  });

  it("can't tick a fifth stat", async () => {
    setup();
    await screen.findByText("Stats on your card");
    fireEvent.click(box("Total games"));
    expect(ticked()).toHaveLength(4);
    const off = screen.getAllByRole<HTMLInputElement>("checkbox").filter((b) => !b.checked);
    expect(off.length).toBeGreaterThan(0);
    expect(off.every((b) => b.disabled)).toBe(true);
  });

  it("doesn't offer Hours tracked unless friends see hours", async () => {
    setup({}, ["score"]);
    await screen.findByText("Stats on your card");
    expect(screen.queryByRole("checkbox", { name: "Hours tracked" })).toBeNull();
    cleanup();
    setup();
    await screen.findByRole("checkbox", { name: "Hours tracked" });
  });

  it("saves the keys in the options' order", async () => {
    const store = setup();
    await screen.findByText("Stats on your card");
    fireEvent.click(box("Played"));
    fireEvent.click(box("Playing"));
    fireEvent.click(box("Hours tracked"));
    fireEvent.click(box("Total games"));
    fireEvent.click(saveButton());
    await screen.findByRole("status");
    expect(await store.myCard("games")).toEqual({ featuredId: null, stats: ["count:", "sum:hours", "avg:score"] });
    expect(saveButton().disabled).toBe(true);
  });

  it("shows a featured item, and Clear + Save stores null and keeps the stats", async () => {
    const store = setup({ cards: { games: { featuredId: "g2", stats: ["count:"] } } });
    await screen.findByText("Featured: Zed");
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await screen.findByRole("status");
    expect(await store.myCard("games")).toEqual({ featuredId: null, stats: ["count:"] });
    screen.getByText(/Automatic: what you're playing now: Alpha/);
  });

  it("calls onSaved after a successful save, not after not_found", async () => {
    const onSaved = vi.fn();
    const store = setup({}, undefined, items, onSaved);
    await screen.findByText("Stats on your card");
    fireEvent.click(box("Total games"));
    fireEvent.click(saveButton());
    await screen.findByRole("status");
    expect(onSaved).toHaveBeenCalledTimes(1);

    store.setCard = async () => "not_found";
    fireEvent.click(box("Hours tracked"));
    fireEvent.click(saveButton());
    await screen.findByText("That item no longer exists.");
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("warns about a featured private item",async () => {
    setup({ cards: { games: { featuredId: "g1", stats: [] } } });
    await screen.findByText("Featured: Secret");
    screen.getByText("Only you can see this item, so friends see the automatic pick instead.");
  });

  it("explains the automatic pick, with items friends can see only", async () => {
    setup();
    await screen.findByText("Automatic: what you're playing now: Alpha");
    cleanup();
    setup({}, undefined, [items[0]]);
    await screen.findByText("Automatic: what you're playing now, nothing right now");
  });

  it("treats a deleted featured item as automatic", async () => {
    setup({ cards: { games: { featuredId: "gone", stats: [] } } });
    await screen.findByText(/Automatic: what you're playing now/);
    expect(screen.queryByText(/^Featured:/)).toBeNull();
  });
});
