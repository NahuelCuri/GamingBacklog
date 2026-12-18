// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CollectionKey } from "@/lib/collection/types";
import { memoryGoalStore, type GoalStore } from "@/lib/goals";
import { useGoals } from "./useGoals";

describe("useGoals", () => {
  it("loads the library's goals", async () => {
    const store = memoryGoalStore({ games: { 2026: 10 } });
    const { result } = renderHook(() => useGoals("games", store, true));
    expect(result.current?.goals).toBeNull();
    await waitFor(() => expect(result.current?.goals).toEqual({ 2026: 10 }));
    expect(result.current?.error).toBeNull();
  });

  it("is off without a store or when disabled", () => {
    expect(renderHook(() => useGoals("games", null, true)).result.current).toBeNull();
    expect(renderHook(() => useGoals("games", memoryGoalStore(), false)).result.current).toBeNull();
  });

  it("reads a failed load as no goals, with the reason", async () => {
    const store: GoalStore = { ...memoryGoalStore(), load: () => Promise.reject(new Error("no table")) };
    const { result } = renderHook(() => useGoals("games", store, true));
    await waitFor(() => expect(result.current?.goals).toEqual({}));
    expect(result.current?.error).toBe("no table");
  });

  it("drops the old goals when the collection changes", async () => {
    const store = memoryGoalStore({ games: { 2026: 10 }, books: { 2026: 5 } });
    const { result, rerender } = renderHook(({ c }: { c: CollectionKey }) => useGoals(c, store, true), { initialProps: { c: "games" } });
    await waitFor(() => expect(result.current?.goals).toEqual({ 2026: 10 }));
    rerender({ c: "books" });
    expect(result.current?.goals).toBeNull();
    await waitFor(() => expect(result.current?.goals).toEqual({ 2026: 5 }));
  });

  it("sets a goal at once and rolls it back when saving fails", async () => {
    const store: GoalStore = { ...memoryGoalStore({ games: { 2026: 10 } }), set: vi.fn(() => new Promise<void>((_, rej) => setTimeout(() => rej(new Error("denied")), 10))) };
    const { result } = renderHook(() => useGoals("games", store, true));
    await waitFor(() => expect(result.current?.goals).toEqual({ 2026: 10 }));
    let saving: Promise<void> | undefined;
    act(() => {
      saving = result.current?.setGoal(2026, 20);
    });
    expect(result.current?.goals).toEqual({ 2026: 20 });
    await act(async () => saving);
    expect(result.current?.goals).toEqual({ 2026: 10 });
    expect(result.current?.error).toBe("denied");
  });

  it("rolls back a goal whose save fails at once", async () => {
    const store: GoalStore = { ...memoryGoalStore({ games: { 2026: 10 } }), remove: () => Promise.reject(new Error("denied")) };
    const { result } = renderHook(() => useGoals("games", store, true));
    await waitFor(() => expect(result.current?.goals).toEqual({ 2026: 10 }));
    await act(async () => {
      await result.current?.setGoal(2026, null);
    });
    expect(result.current?.goals).toEqual({ 2026: 10 });
    expect(result.current?.error).toBe("denied");
  });

  it("keeps a goal that saved", async () => {
    const store = memoryGoalStore({ games: { 2026: 10 } });
    const { result } = renderHook(() => useGoals("games", store, true));
    await waitFor(() => expect(result.current?.goals).toEqual({ 2026: 10 }));
    await act(async () => {
      await result.current?.setGoal(2027, 3);
    });
    expect(result.current?.goals).toEqual({ 2026: 10, 2027: 3 });
    expect(store.rows.games).toEqual({ 2026: 10, 2027: 3 });
  });
});
