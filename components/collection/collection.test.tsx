// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import { blankDraft, currentMonthKey, draftFromItem, groupByMonth, monthCards, monthDetail, monthLabel } from "@/lib/collection";
import type { CollectionKey, Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE, hasView, readUrlState, writeUrlState, type UrlState } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { currencyMoney, fetchRate, useCurrency } from "@/lib/hooks/useCurrency";
import { usd } from "@/lib/spending";
import { seed } from "@/tests/seeds";
import { CollectionContext, type CollectionCtx } from "./CollectionContext";
import { ItemModal, type ModalState } from "./ItemModal";
import { LibraryView } from "./LibraryView";
import { MonthsView } from "./MonthsView";

afterEach(cleanup);

// The item form asks for the sharing store, which needs a signed-in user; none here.
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));

function makeCtx(key: CollectionKey, items: Item[], over: Partial<CollectionCtx> = {}) {
  const actions = { save: vi.fn(), remove: vi.fn(), loadStarter: vi.fn(), refresh: vi.fn(), loadAll: vi.fn(async () => {}), loadMonth: vi.fn(async () => {}) };
  const ctx: CollectionCtx = {
    collection: key, cfg: COLLECTIONS[key], data: { ...initialCollectionState, status: "ready", items, full: true }, items,
    actions: actions as never, goals: null, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
    month: currentMonthKey(), setMonth: () => {}, openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(), ...over,
  };
  return { ctx, actions };
}

/** Renders LibraryView with URL state held in React state, like the real page. */
function renderLibrary(key: CollectionKey, items: Item[]) {
  const { ctx, actions } = makeCtx(key, items);
  function Harness() {
    const [url, setUrlState] = useState<UrlState>(DEFAULT_URL_STATE);
    const [month, setMonth] = useState(currentMonthKey);
    const setUrl = (p: Partial<UrlState> | ((s: UrlState) => Partial<UrlState>)) => setUrlState((s) => ({ ...s, ...(typeof p === "function" ? p(s) : p) }));
    return (
      <CollectionContext.Provider value={{ ...ctx, url, setUrl, month, setMonth }}>
        <LibraryView />
      </CollectionContext.Provider>
    );
  }
  render(<Harness />);
  return { ctx, actions };
}

// Each row's title is the button that opens its details.
const rowButtons = () => screen.queryAllByRole("button").filter((b) => b.getAttribute("aria-controls")?.startsWith("detail-"));
const rowTitles = () => rowButtons().map((r) => r.textContent);

describe("library view (games seed)", () => {
  const games = seed("games");

  it("shows the metric strip and one row per game", () => {
    renderLibrary("games", games);
    expect(screen.getByText("games")).toBeTruthy();
    expect(rowButtons()).toHaveLength(games.length);
  });

  it("pages long libraries at 150 rows", () => {
    const many = Array.from({ length: 160 }, (_, i) => ({ ...games[i % games.length], id: "p" + i }));
    renderLibrary("games", many);
    expect(rowButtons()).toHaveLength(150);
    fireEvent.click(screen.getByRole("button", { name: /Showing 150 of 160 · load 10 more/ }));
    expect(rowButtons()).toHaveLength(160);
  }, 30_000); // renders 160 rows in jsdom

  it("searches, filters by status and sorts by title", () => {
    renderLibrary("games", games);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search your library" }), { target: { value: "plague" } });
    expect(rowTitles()).toEqual(games.filter((g) => /plague/i.test(String(g.title))).map((g) => g.title));

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    fireEvent.click(screen.getByRole("button", { name: "Playing" }));
    expect(rowTitles().length).toBe(games.filter((g) => g.status === "playing").length);

    fireEvent.click(screen.getByRole("button", { name: "Sort by Title" }));
    const titles = rowTitles();
    expect(titles).toEqual([...titles].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  });

  it("expands a row with details and deletes in one click (the page offers Undo)", () => {
    const { ctx } = renderLibrary("games", games);
    const first = rowButtons()[0];
    fireEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(first.getAttribute("aria-controls")!)!;
    fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
    expect(ctx.removeItem).toHaveBeenCalledTimes(1);
  });

  it("filters by tags and by how it was got from their toolbar menus", () => {
    renderLibrary("games", games);
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    const menu = screen.getByRole("dialog", { name: "Tags" });
    fireEvent.click(within(menu).getByRole("checkbox", { name: /^Adventure/ }));
    fireEvent.click(within(menu).getByRole("checkbox", { name: /^Action/ }));
    const both = games.filter((g) => ["Adventure", "Action"].every((t) => (g.tags as string[] | undefined)?.includes(t)));
    expect(rowTitles().length).toBe(both.length);
    // the button names what's picked, and its ✕ clears it
    expect(screen.getByRole("button", { name: "Tags: Adventure +1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear Tags" }));
    expect(rowTitles().length).toBe(games.length);
  });

  it("clicking a tag chip filters by that tag", () => {
    renderLibrary("games", games);
    const tag = String((games.find((g) => (g.tags as string[])?.length)!.tags as string[])[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Filter by tag " + tag })[0]);
    expect(screen.getByRole("button", { name: "Tags: " + tag })).toBeTruthy();
    expect(rowTitles().length).toBe(games.filter((g) => (g.tags as string[] | undefined)?.includes(tag)).length);
  });

  it("offers the starter set when the library is empty", () => {
    const { actions } = renderLibrary("games", []);
    fireEvent.click(screen.getByRole("button", { name: "Load starter set" }));
    expect(actions.loadStarter).toHaveBeenCalled();
  });
});

describe("library view (expenses seed)", () => {
  it("shows one month at a time, the current one first", () => {
    const tx = seed("expenses");
    renderLibrary("expenses", tx);
    const trigger = () => screen.getByRole("button", { name: /^Month: / });
    expect(trigger().getAttribute("aria-label")).toBe("Month: " + monthLabel(currentMonthKey()));
    const byMonth = groupByMonth(tx);
    const k = Object.keys(byMonth).sort()[0];
    // Open the picker, walk back to the target year, then click the month cell.
    fireEvent.click(trigger());
    const [y, m] = k.split("-").map(Number);
    for (let year = new Date().getFullYear(); year > y; year--) fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
    fireEvent.click(screen.getByRole("gridcell", { name: new Date(y, m - 1, 1).toLocaleString(undefined, { month: "long", year: "numeric" }) }));
    expect(trigger().getAttribute("aria-label")).toBe("Month: " + monthLabel(k));
    expect(rowButtons().length).toBe(Math.min(150, byMonth[k].length));
    expect(rowButtons().length).toBeLessThan(tx.length);
  });
});

// ---------------------------------------------------------------- modal

function renderModal(key: CollectionKey, initial: ModalState, items: Item[] = []) {
  const { ctx, actions } = makeCtx(key, items);
  const onClose = vi.fn();
  function Harness() {
    const [modal, setModal] = useState<ModalState | null>(initial);
    return (
      <CollectionContext.Provider value={ctx}>
        {modal ? <ItemModal modal={modal} setModal={setModal} onClose={onClose} /> : null}
      </CollectionContext.Provider>
    );
  }
  render(<Harness />);
  return { actions, onClose, ctx };
}

describe("item modal", () => {
  it("adds a game: needs a title, adds tags, saves a normalized item", () => {
    const { actions, onClose } = renderModal("games", { mode: "add", draft: blankDraft(COLLECTIONS.games) });
    const dialog = screen.getByRole("dialog", { name: "Add game" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add game" }));
    expect(actions.save).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByRole("textbox", { name: "Title" }), { target: { value: "  Hades  " } });
    const tagInput = within(dialog).getByRole("textbox", { name: "Tags — add a tag" });
    fireEvent.change(tagInput, { target: { value: "Roguelike" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    fireEvent.change(within(dialog).getByRole("spinbutton", { name: "Score /10" }), { target: { value: "9.5" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Steam" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add game" }));

    expect(actions.save).toHaveBeenCalledTimes(1);
    expect(actions.save.mock.calls[0][0]).toMatchObject({ title: "Hades", tags: ["Roguelike"], score: 9.5, platform: "Steam", status: "backlog", hours: null });
    expect(onClose).toHaveBeenCalled();
  });

  it("games: 'Visible to' saves the picked visibility; expenses have no picker", () => {
    const g = seed("games")[0];
    const { actions } = renderModal("games", { mode: "edit", draft: draftFromItem(COLLECTIONS.games, g) }, [g]);
    const dialog = screen.getByRole("dialog", { name: "Edit game" });
    expect(within(dialog).getByText("Visible to")).toBeTruthy();
    fireEvent.click(within(within(dialog).getByRole("radiogroup", { name: "Who can see this" })).getByRole("radio", { name: "Friends" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(actions.save.mock.calls[0][0]).toMatchObject({ id: g.id, visibility: "friends" });
    cleanup();

    renderModal("expenses", { mode: "add", draft: blankDraft(COLLECTIONS.expenses) });
    expect(screen.queryByText("Visible to")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Who can see this" })).toBeNull();
  });

  it("warns about duplicate titles", () => {
    const games = seed("games");
    renderModal("games", { mode: "add", draft: { ...blankDraft(COLLECTIONS.games), title: String(games[0].title).toUpperCase() } }, games);
    expect(screen.getByText(/is already in your backlog/)).toBeTruthy();
  });

  it("expenses: the account group appears only for transfers and is cleared when hidden", () => {
    const tx = seed("expenses");
    const transfer = tx.find((t) => t.type === "transfer" && t.account)!;
    const { actions } = renderModal("expenses", { mode: "edit", draft: draftFromItem(COLLECTIONS.expenses, transfer) }, tx);
    const dialog = screen.getByRole("dialog", { name: "Edit transaction" });
    const accountBtn = within(dialog).getByRole("button", { name: String(transfer.account), hidden: true });
    expect(accountBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(dialog).getByRole("button", { name: "Expense" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(actions.save.mock.calls[0][0]).toMatchObject({ id: transfer.id, type: "expense", account: "" });
  });

  it("edit: delete is one click and goes through the page's Undo", () => {
    const g = seed("games")[0];
    const { ctx } = renderModal("games", { mode: "edit", draft: draftFromItem(COLLECTIONS.games, g) }, [g]);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(ctx.removeItem).toHaveBeenCalledWith(g);
  });

  it("closes on Escape", async () => {
    vi.useFakeTimers();
    const { onClose } = renderModal("games", { mode: "add", draft: blankDraft(COLLECTIONS.games) });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

// ---------------------------------------------------------------- url state

describe("url state", () => {
  it("round-trips view and filters and keeps unrelated params", () => {
    const s: UrlState = { view: "stats", q: "zelda", status: "played", catFilter: "Food", tagFilters: ["RPG", "Open World"], sortKey: "score", sortDir: "desc" };
    const qs = writeUrlState("?x=1", s);
    expect(qs).toContain("x=1");
    expect(readUrlState(qs)).toEqual(s);
    expect(writeUrlState("", DEFAULT_URL_STATE)).toBe("");
    expect(readUrlState("?view=bogus").view).toBe("library");
  });
});

describe("months view (expenses seed)", () => {
  const txns = seed("expenses");

  it("lists months newest first and drills into one", () => {
    const { ctx } = makeCtx("expenses", txns);
    render(
      <CollectionContext.Provider value={ctx}>
        <MonthsView />
      </CollectionContext.Provider>,
    );
    const cards = screen.getAllByRole("button", { name: /^Open / });
    const cardsData = monthCards(COLLECTIONS.expenses, txns);
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(cardsData.map((c) => "Open " + c.label));

    fireEvent.keyDown(cards[0], { key: "Enter" });
    const detail = monthDetail(COLLECTIONS.expenses, txns, cardsData[0].key)!;
    expect(screen.getByText(detail.label)).toBeTruthy();
    const rows = screen.getAllByRole("button", { name: /^Edit / });
    expect(rows).toHaveLength(detail.txns.length);

    fireEvent.click(rows[0]);
    expect(ctx.openEdit).toHaveBeenCalledWith(txns.find((x) => x.id === detail.txns[0].id));

    fireEvent.click(screen.getByRole("button", { name: "← All months" }));
    expect(screen.getAllByRole("button", { name: /^Open / })).toHaveLength(cards.length);
  });

  it("shows the empty state without transactions", () => {
    const { ctx } = makeCtx("expenses", []);
    render(
      <CollectionContext.Provider value={ctx}>
        <MonthsView />
      </CollectionContext.Provider>,
    );
    expect(screen.getByText("No transactions yet.")).toBeTruthy();
  });
});

describe("tabs a collection lacks", () => {
  it("fall back to the library", () => {
    expect(hasView(COLLECTIONS.games, "months")).toBe(false);
    expect(hasView(COLLECTIONS.expenses, "months")).toBe(true);
    expect(hasView(COLLECTIONS.expenses, "roulette")).toBe(false);
    expect(hasView(COLLECTIONS.games, "stats")).toBe(true);
  });

  it("shows People only when sharing makes it available", () => {
    expect(hasView(COLLECTIONS.games, "people")).toBe(false);
    expect(hasView(COLLECTIONS.games, "people", true)).toBe(true);
    expect(readUrlState("?view=people").view).toBe("people");
  });
});

describe("display currency", () => {
  const cur = { base: "USD", baseSymbol: "US$", alt: "ARS", altSymbol: "AR$", fallbackRate: 1000, api: "https://rates.test/latest/USD" };

  it("formats in the base currency, or the alternative at the live or fallback rate", () => {
    expect(currencyMoney(undefined, "alt", 5).money(12)).toBe("$12");
    expect(currencyMoney(cur, "base", 1200).money(12)).toBe("US$12");
    expect(currencyMoney(cur, "alt", 1200).money(12)).toBe("AR$14,400");
    expect(currencyMoney(cur, "alt", null).money(12)).toBe("AR$12,000");
  });

  it("reads the rate from the API and ignores bad answers", async () => {
    const answer = (body: unknown) => (async () => ({ json: async () => body })) as unknown as typeof fetch;
    expect(await fetchRate(cur, answer({ rates: { ARS: 1234.5 } }))).toBe(1234.5);
    expect(await fetchRate(cur, answer({ rates: {} }))).toBeNull();
    expect(await fetchRate(cur, (async () => { throw new Error("offline"); }) as never)).toBeNull();
    expect(await fetchRate({ ...cur, api: undefined })).toBeNull();
  });

  it("the header toggle switches every amount", () => {
    function Harness() {
      const { money, toggle } = useCurrency(cur);
      const { ctx } = makeCtx("expenses", seed("expenses"), { money, currency: toggle });
      return (
        <CollectionContext.Provider value={ctx}>
          <span data-testid="amt">{money.money(1)}</span>
          {toggle && (
            <button type="button" onClick={() => toggle.setChoice("alt")}>
              alt
            </button>
          )}
        </CollectionContext.Provider>
      );
    }
    vi.stubGlobal("fetch", async () => ({ json: async () => ({}) }));
    render(<Harness />);
    expect(screen.getByTestId("amt").textContent).toBe("US$1");
    fireEvent.click(screen.getByRole("button", { name: "alt" }));
    expect(screen.getByTestId("amt").textContent).toBe("AR$1,000");
    vi.unstubAllGlobals();
  });
});
