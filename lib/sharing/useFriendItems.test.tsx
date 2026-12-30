// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryProfileReader, memorySharingStore, type Friend, type SharedCollection, type SharedItem } from "./store";
import { useFriendItems } from "./useSharing";

afterEach(cleanup);

const ana: Friend = { userId: "ana", handle: "ana_1", displayName: "Ana", status: "accepted", incoming: false };

function sources(friends: Friend[] = [ana]) {
  const store = memorySharingStore({ friends });
  const reader = memoryProfileReader({
    items: {
      ana: [
        { ownerId: "ana", collection: "games", audience: "friends", item: { id: "g", title: "Hades" } },
        { ownerId: "ana", collection: "books", audience: "friends", item: { id: "b", title: "Emma" } },
      ],
    },
  });
  return { store, reader, asked: vi.spyOn(store, "friends"), read: vi.spyOn(reader, "sharedItemsOf") };
}

type Props = { c: SharedCollection };
const mount = (s: ReturnType<typeof sources>) => renderHook(({ c }: Props) => useFriendItems(s.store, s.reader, c), { initialProps: { c: "games" } });

describe("useFriendItems", () => {
  it("requests nothing before load, and only once after", async () => {
    const s = sources();
    const { result, rerender } = mount(s);
    const load = result.current.load;
    expect(s.asked).not.toHaveBeenCalled();
    expect(result.current.index).toBeNull();

    act(() => {
      result.current.load();
      result.current.load();
    });
    await waitFor(() => expect(result.current.index?.has("hades")).toBe(true));
    act(() => result.current.load());
    expect(s.asked).toHaveBeenCalledTimes(1);
    expect(s.read).toHaveBeenCalledTimes(1);
    expect(s.read).toHaveBeenCalledWith("games", ["ana"]);
    expect(result.current.load).toBe(load);

    const before = result.current;
    rerender({ c: "games" });
    expect(result.current).toBe(before);
  });

  it("with no accepted friends, an empty index without reading items", async () => {
    const s = sources([{ ...ana, status: "pending" }]);
    const { result } = mount(s);
    act(() => result.current.load());
    await waitFor(() => expect(result.current.index?.size).toBe(0));
    expect(s.read).not.toHaveBeenCalled();
  });

  it("stays null after an error and tries again on the next call", async () => {
    const s = sources();
    s.read.mockRejectedValueOnce(new Error("offline"));
    const { result } = mount(s);
    await act(async () => result.current.load());
    expect(result.current.index).toBeNull();
    act(() => result.current.load());
    await waitFor(() => expect(result.current.index?.has("hades")).toBe(true));
    expect(s.read).toHaveBeenCalledTimes(2);
  });

  it("drops the index when the collection changes, and doesn't bring it back", async () => {
    const s = sources();
    const { result, rerender } = mount(s);
    act(() => result.current.load());
    await waitFor(() => expect(result.current.index).not.toBeNull());
    rerender({ c: "books" });
    expect(result.current.index).toBeNull();
    rerender({ c: "games" });
    expect(result.current.index).toBeNull();
  });

  it("ignores a late answer for the old collection", async () => {
    const s = sources();
    let answer: (m: Map<string, SharedItem[]>) => void = () => {};
    s.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { result, rerender } = mount(s);
    await act(async () => result.current.load());
    rerender({ c: "books" });
    act(() => result.current.load());
    await waitFor(() => expect(result.current.index?.has("emma")).toBe(true));
    await act(async () => answer(new Map([["ana", [{ audience: "friends", item: { id: "g", title: "Hades" } }]]])));
    expect(result.current.index?.has("emma")).toBe(true);
    expect(result.current.index?.has("hades")).toBe(false);
  });

  it("does nothing without a store, a reader or a collection", () => {
    const s = sources();
    for (const [store, reader, c] of [[null, s.reader, "games"], [s.store, null, "games"], [s.store, s.reader, null]] as const) {
      const { result } = renderHook(() => useFriendItems(store, reader, c));
      act(() => result.current.load());
      expect(result.current.index).toBeNull();
    }
    expect(s.asked).not.toHaveBeenCalled();
    expect(s.read).not.toHaveBeenCalled();
  });
});
