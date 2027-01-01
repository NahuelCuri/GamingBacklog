import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { blankDraft, comboSuggestions, itemFromDraft } from "./draft";
import type { Item, ModalField } from "./types";

describe("itemFromDraft visibility", () => {
  const cfg = COLLECTIONS.games;
  const draft = (visibility?: unknown) => ({ ...blankDraft(cfg), title: "Hades", ...(visibility === undefined ? {} : { visibility }) });

  it("keeps a valid visibility", () => expect(itemFromDraft(cfg, draft("friends")).visibility).toBe("friends"));
  it("drops an invalid one", () => expect(itemFromDraft(cfg, draft("everyone"))).not.toHaveProperty("visibility"));
  it("adds none to a fresh draft", () => expect(itemFromDraft(cfg, draft())).not.toHaveProperty("visibility"));
});

describe("new item's auto date", () => {
  const cfg = COLLECTIONS.expenses;
  const date = (today: Date, month?: string) => blankDraft(cfg, today, month).date;

  it("is today's local date, even late at night", () => {
    // 23:30 local is already the next day in UTC anywhere west of Greenwich.
    expect(date(new Date(2026, 9, 31, 23, 30))).toBe("2026-10-31");
  });

  it("stays today when the month shown is this one", () => {
    expect(date(new Date(2026, 9, 14), "2026-10")).toBe("2026-10-14");
  });

  it("lands in an earlier month shown, on the same day of the month", () => {
    expect(date(new Date(2026, 9, 14), "2026-08")).toBe("2026-08-14");
  });

  it("caps the day at that month's last", () => {
    expect(date(new Date(2026, 9, 31), "2026-09")).toBe("2026-09-30");
    expect(date(new Date(2026, 9, 31), "2026-02")).toBe("2026-02-28");
  });
});

describe("comboSuggestions", () => {
  const language = COLLECTIONS.books.modal.groups.flatMap((g) => g.fields).find((f) => f.key === "language")!;
  const books = (...langs: string[]): Item[] => langs.map((l, i) => ({ id: String(i), language: l }));
  const plain: ModalField = { key: "category", label: "Category", kind: "combo" };
  const spent = (...categories: string[]): Item[] => categories.map((category, i) => ({ id: String(i), category }));

  it("offers the three languages used most before typing", () => {
    expect(comboSuggestions(books("Polish", "Spanish", "Polish", "English", "Spanish", "Polish", "Danish", "English"), language, "")).toEqual(["Polish", "English", "Spanish"]);
  });

  it("offers no unused language before typing", () => {
    expect(comboSuggestions(books("Spanish", "English", "Spanish"), language, "")).toEqual(["Spanish", "English"]);
    expect(comboSuggestions([], language, "")).toEqual([]);
  });

  it("keeps offering unused values where there's no limit", () => {
    expect(comboSuggestions([], { ...plain, suggest: ["Food", "Rent"] }, "")).toEqual(["Food", "Rent"]);
  });

  it("offers only languages that start with what's typed", () => {
    expect(comboSuggestions([], language, "S")).toEqual(["Spanish", "Swedish"]);
  });

  it("falls back to a match inside the word", () => {
    expect(comboSuggestions([], language, "guese")).toEqual(["Portuguese"]);
  });

  it("doesn't offer what's already typed in full", () => {
    expect(comboSuggestions([], language, "spanish")).toEqual([]);
  });

  it("matches the start of any word", () => {
    expect(comboSuggestions(spent("Home rent", "Parenting"), plain, "rent")).toEqual(["Home rent"]);
  });

  it("offers up to twelve without a limit of its own", () => {
    expect(comboSuggestions(spent(..."ABCDEFGHIJKLMNO"), plain, "")).toHaveLength(12);
  });
});
