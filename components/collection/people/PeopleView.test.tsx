// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTIONS } from "@/config/collections";
import type { Item } from "@/lib/collection/types";
import { DEFAULT_URL_STATE } from "@/lib/collection/url-state";
import { initialCollectionState } from "@/lib/data/collection-state";
import { memoryProfileReader, memorySharingStore, type Friend, type MemorySharingState, type Profile } from "@/lib/sharing/store";
import { usd } from "@/lib/spending";
import { CollectionContext } from "../CollectionContext";

vi.mock("@/components/shell/ShellProvider", () => ({ useShell: () => ({ libs: ["games"], navigate: vi.fn(), openSettings: vi.fn() }) }));

const { PeopleView } = await import("./PeopleView");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const fields: MemorySharingState["fields"] = {
  games: [
    { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
    { field: "status", key: "status", locked: true, defaultFriends: true, defaultPublic: true },
    { field: "score", key: "score", locked: false, defaultFriends: true, defaultPublic: true },
  ],
  books: [],
  movies: [],
};

const mine: Item[] = [
  { id: "m1", title: "Secret Game", status: "playing", score: 1, visibility: "private" },
  { id: "m2", title: "Shared Game", status: "playing", score: 8, visibility: "friends" },
  { id: "m3", title: "Done Game", status: "played", score: 6, visibility: "friends" },
];

const profile = (userId: string, handle: string, displayName: string | null, isPublic = true): Profile => ({ userId, handle, displayName, isPublic });
const friend = (p: Profile, status: Friend["status"] = "accepted", incoming = false): Friend => ({ userId: p.userId, handle: p.handle, displayName: p.displayName, status, incoming });
const game = (ownerId: string, item: Item) => ({ collection: "games" as const, ownerId, audience: "friends" as const, item });

const alice = profile("alice", "alice_a", "Alice A");
const bob = profile("bob", "bob_b", "Bob B");
const carol = profile("carol", "carol_c", "Carol C");
const dan = profile("dan", "dan_d", null);

function setup(init: Partial<MemorySharingState> = {}, reader = memoryProfileReader()) {
  const store = memorySharingStore({
    profile: profile("me", "me_user", "Me Myself", false),
    fields,
    rules: { games: { friends: ["score"], public: [] }, books: { friends: [], public: [] }, movies: { friends: [], public: [] } },
    ...init,
  });
  const requestFriend = vi.spyOn(store, "requestFriend");
  render(
    <CollectionContext.Provider
      value={{
        collection: "games", cfg: COLLECTIONS.games, data: { ...initialCollectionState, status: "ready", items: mine, full: true }, items: mine,
        actions: null, goals: null, money: usd, isMobile: false, peopleAvailable: true, url: DEFAULT_URL_STATE, setUrl: () => {},
        month: "2026-01", setMonth: vi.fn(), openAdd: vi.fn(), openEdit: vi.fn(), openShare: vi.fn(), openStatsImage: vi.fn(), removeItem: vi.fn(),
      }}
    >
      <PeopleView store={store} reader={reader} />
    </CollectionContext.Provider>,
  );
  return { store, requestFriend };
}

const cardOf = (name: string) => screen.getByRole("link", { name: new RegExp(name) });

describe("PeopleView", () => {
  it("shows your own card as friends see it: private items never count or feature", async () => {
    setup();
    const you = await screen.findByRole("link", { name: /You/ });
    expect(within(you).getByText("Me Myself")).toBeTruthy();
    expect(within(you).getByText("Playing", { selector: "div" })).toBeTruthy();
    expect(within(you).getByText("Shared Game")).toBeTruthy();
    expect(within(you).queryByText("Secret Game")).toBeNull();
    // Played 1, Playing 1 (the private playing game doesn't count), Avg score 7.
    expect(within(you).getByText("Played").previousElementSibling?.textContent).toBe("1");
    expect(within(you).getByText("Avg score").previousElementSibling?.textContent).toBe("7.0");
    expect(you.getAttribute("href")).toBe("/GamingBacklog/u/?h=me_user&t=games&from=people");
  });

  it("edits your card in place: Edit card opens the editor, Done closes it, no dialog", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Edit card" }));
    await screen.findByRole("button", { name: "Save card" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Done" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: "Save card" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit card" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("updates your own card after saving a stat change", async () => {
    setup();
    const you = await screen.findByRole("link", { name: /You/ });
    expect(within(you).queryByText("Total games")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit card" }));
    await screen.findByText("Stats on your card");
    fireEvent.click(screen.getByRole("checkbox", { name: "Total games" }));
    fireEvent.click(screen.getByRole("button", { name: "Save card" }));
    await waitFor(() => expect(within(screen.getByRole("link", { name: /You/ })).getByText("Total games")).toBeTruthy());
  });

  it("says Nothing shared yet on a card with nothing to show", async () => {
    setup({ friends: [friend(alice)] }, memoryProfileReader({ profiles: [alice], items: { all: [] } }));
    const a = await screen.findByRole("link", { name: /Alice A/ });
    expect(within(a).getByText("Nothing shared yet")).toBeTruthy();
    expect(within(screen.getByRole("link", { name: /You/ })).queryByText("Nothing shared yet")).toBeNull();
  });

  it("puts a friend with a featured item first, names it, and shows the card's chosen stats", async () => {
    const reader = memoryProfileReader({
      profiles: [alice, bob],
      items: {
        all: [
          game("alice", { id: "a1", title: "Alice Hits", status: "played", score: 9 }),
          game("alice", { id: "a2", title: "Alice Hours", status: "played", score: 7 }),
          game("bob", { id: "b1", title: "Bob Now", status: "playing", score: 5 }),
        ],
      },
      cards: [{ ownerId: "alice", collection: "games", featuredId: "a1", stats: ["statusCount:played"] }],
    });
    setup({ friends: [friend(bob), friend(alice)] }, reader);
    const a = await screen.findByRole("link", { name: /Alice A/ });
    const b = cardOf("Bob B");
    // Both have a featured item (chosen / automatic), so they sort by name.
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(a).getByText("Featured")).toBeTruthy();
    expect(within(a).getByText("Alice Hits")).toBeTruthy();
    expect(within(a).getByText("Played").previousElementSibling?.textContent).toBe("2");
    expect(within(a).queryByText("Avg score")).toBeNull();
    expect(within(b).getByText("Playing", { selector: "div" })).toBeTruthy();
    expect(within(b).getByText("Bob Now")).toBeTruthy();
    expect(a.getAttribute("href")).toBe("/GamingBacklog/u/?h=alice_a&t=games&from=people");
  });

  it("lists a friend with something current before one with nothing, whatever the name", async () => {
    const reader = memoryProfileReader({
      profiles: [alice, bob],
      items: { all: [game("alice", { id: "a1", title: "Alice Done", status: "played" }), game("bob", { id: "b1", title: "Bob Now", status: "playing" })] },
    });
    setup({ friends: [friend(alice), friend(bob)] }, reader);
    await screen.findByRole("link", { name: /Alice A/ });
    const links = screen.getAllByRole("link").map((l) => l.textContent ?? "");
    expect(links.findIndex((t) => t.includes("Bob B"))).toBeLessThan(links.findIndex((t) => t.includes("Alice A")));
  });

  it("shows an empty message with no friends", async () => {
    setup();
    await screen.findByText("No friends yet. Find people below.");
  });

  it("shows Requests with an incoming request, and Accept moves that person into Friends", async () => {
    setup({ friends: [friend(dan, "pending", true)] }, memoryProfileReader({ profiles: [dan], items: { all: [] } }));
    const requests = await screen.findByRole("region", { name: "Requests" });
    expect(within(requests).getByText("Wants to be friends")).toBeTruthy();
    fireEvent.click(within(requests).getByLabelText("Accept @dan_d"));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Requests" })).toBeNull());
    const friends = screen.getByRole("region", { name: "Friends" });
    await waitFor(() => expect(within(friends).getByRole("link", { name: /dan_d/ })).toBeTruthy());
  });

  describe("search", () => {
    const reader = () => memoryProfileReader({ profiles: [profile("me", "me_user", "Me Myself"), alice, carol, dan, profile("eve", "eve_e", "Eve", false)] });
    const search = async (q: string) => {
      fireEvent.change(await screen.findByLabelText("Handle or name"), { target: { value: q } });
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    };

    it("leaves out yourself and private profiles, and Add friend turns into Request sent", async () => {
      const { requestFriend } = setup({ people: [carol] }, reader());
      await search("_c");
      await screen.findByText("Carol C");
      const row = screen.getByText("Carol C").closest("li") as HTMLElement;
      fireEvent.click(within(row).getByRole("button", { name: "Add friend" }));
      await waitFor(() => expect(requestFriend).toHaveBeenCalledWith("carol_c"));
      await within(row).findByText("Request sent");
      expect(within(row).getByRole("link", { name: "View profile" }).getAttribute("href")).toBe("/GamingBacklog/u/?h=carol_c&t=games&from=people");
    });

    it("shows an accepted friend as Friend and an incoming request as Accept", async () => {
      setup({ friends: [friend(alice), friend(dan, "pending", true)] }, reader());
      await search("alice");
      const aliceRow = (await screen.findByText("Alice A", { selector: "div" })).closest("li") as HTMLElement;
      expect(within(aliceRow).getByText("Friend")).toBeTruthy();
      await search("dan_d");
      const danRow = (await within(await screen.findByRole("region", { name: "Find people" })).findByText("@dan_d", { selector: "div" })).closest("li") as HTMLElement;
      expect(within(danRow).getByRole("button", { name: "Accept" })).toBeTruthy();
    });

    it("keeps the results after Accept, and the row turns into Friend", async () => {
      setup({ friends: [friend(dan, "pending", true)] }, reader());
      await search("dan_d");
      const row = (await within(await screen.findByRole("region", { name: "Find people" })).findByText("@dan_d", { selector: "div" })).closest("li") as HTMLElement;
      fireEvent.click(within(row).getByRole("button", { name: "Accept" }));
      await waitFor(() => expect(within(screen.getByRole("region", { name: "Find people" })).getByText("@dan_d", { selector: "div" }).closest("li")?.textContent).toContain("Friend"));
      expect(screen.getByLabelText<HTMLInputElement>("Handle or name").value).toBe("dan_d");
    });

    it("never lists yourself or a private profile", async () => {
      setup({}, reader());
      await search("me_user");
      await screen.findByText("No public profiles match.");
      await search("eve");
      await waitFor(() => expect(screen.queryByText("Searching…")).toBeNull());
      expect(screen.getByText("No public profiles match.")).toBeTruthy();
    });

    it("offers Send request for an exact handle that isn't a public profile", async () => {
      const eve = profile("eve", "eve_e", "Eve", false);
      const { store, requestFriend } = setup({ people: [eve] }, reader());
      await search("eve_e");
      await screen.findByText("No public profiles match.");
      expect(screen.getByText(/Not in public profiles\? Send a request to/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Send request" }));
      await waitFor(() => expect(requestFriend).toHaveBeenCalledWith("eve_e"));
      expect((await screen.findByRole("status")).textContent).toBe("Request sent to @eve_e.");
      expect(store.state.friends.map((f) => f.handle)).toEqual(["eve_e"]);
      // The new request shows under Requests.
      expect(await screen.findByLabelText("Cancel @eve_e")).toBeTruthy();
    });

    it("says so for a handle nobody has, and for your own", async () => {
      setup({}, reader());
      await search("nobody_here");
      fireEvent.click(await screen.findByRole("button", { name: "Send request" }));
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe("No one has that handle."));
      await search("me_user");
      fireEvent.click(await screen.findByRole("button", { name: "Send request" }));
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe("That's your own handle."));
    });

    it("doesn't add the row for a handle already among the public results", async () => {
      setup({}, reader());
      await search("alice_a");
      await screen.findByText("Alice A");
      expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    });

    it("doesn't offer it for someone already a friend or asked, and follows the searched query, not the typing", async () => {
      const eve = profile("eve", "eve_e", "Eve", false);
      setup({ people: [eve], friends: [friend(eve)] }, reader());
      await search("eve_e");
      await screen.findByText("No public profiles match.");
      expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
      await search("zz");
      await screen.findByText("No public profiles match.");
      fireEvent.change(screen.getByLabelText("Handle or name"), { target: { value: "nobody_here" } });
      expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    });

    it("doesn't offer it for text that isn't a handle", async () => {
      setup({}, reader());
      await search("zz");
      await screen.findByText("No public profiles match.");
      expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    });

    it("says so when nobody matches", async () => {
      setup({}, reader());
      await search("zzzz");
      await screen.findByText("No public profiles match.");
    });
  });
});
