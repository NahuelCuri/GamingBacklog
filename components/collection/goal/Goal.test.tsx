// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { initialCollectionState } from "@/lib/data/collection-state";
import type { GoalsApi } from "@/lib/hooks/useGoals";
import { currentMonthKey } from "@/lib/collection";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { usd } from "@/lib/spending";
import { CollectionContext, type CollectionCtx } from "../CollectionContext";
import { GoalWidget } from "./Goal";

afterEach(cleanup);

const lastYear = new Date().getFullYear() - 1;

const finished = (id: string, finishedOn: string): Item => ({ id, title: id, status: "finished", finished: finishedOn });
const items: Item[] = [finished("a", `${lastYear}-03-10`), finished("b", `${lastYear}-08-21`), finished("c", `${lastYear}-11-02`)];

function makeCtx(goals: GoalsApi | null): CollectionCtx {
  const actions = { save: vi.fn(), remove: vi.fn(), loadStarter: vi.fn(), refresh: vi.fn(), loadAll: vi.fn(async () => {}), loadMonth: vi.fn(async () => {}) };
  return {
    collection: "books", cfg: COLLECTIONS.books, data: { ...initialCollectionState, status: "ready", items, full: true }, items,
    actions: actions as never, goals, money: usd, isMobile: false, url: DEFAULT_URL_STATE, setUrl: () => {},
    month: currentMonthKey(), setMonth: () => {}, openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
  };
}

const goalsOf = (target: number): GoalsApi => ({ goals: { [lastYear]: target }, error: null, setGoal: vi.fn(async () => {}) });

const ui = (goals: GoalsApi | null) => (
  <CollectionContext.Provider value={makeCtx(goals)}>
    <GoalWidget />
  </CollectionContext.Provider>
);

describe("GoalWidget history", () => {
  it("shows how last year ended, and updates when the saved goals change", () => {
    const { rerender } = render(ui(goalsOf(2)));
    expect(screen.getByRole("button", { name: `${lastYear} · 3/2 ✓` })).toBeTruthy();

    rerender(ui(goalsOf(5)));
    expect(screen.getByRole("button", { name: `${lastYear} · 3/5` })).toBeTruthy();
    expect(screen.queryByRole("button", { name: `${lastYear} · 3/2 ✓` })).toBeNull();
  });

  it("renders nothing while goals are not available", () => {
    const { container } = render(ui(null));
    expect(container.innerHTML).toBe("");
  });
});
