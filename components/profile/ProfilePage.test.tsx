// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/lib/collection/types";
import { memoryStore } from "@/lib/data/store";
import { PreviewAuthProvider } from "@/lib/auth";
import {
  memoryProfileReader,
  memorySharingStore,
  type Profile,
  type SharedCollection,
  type SharedItem,
  type ShareableField,
} from "@/lib/sharing/store";

const openSettings = vi.fn();
vi.mock("@/components/shell/ShellProvider", () => ({ useShell: () => ({ libs: ["games"], navigate: vi.fn(), openSettings }) }));

const { ProfilePage } = await import("./ProfilePage");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const owner: Profile = { userId: "owner", handle: "owner_x", displayName: "Owner X", isPublic: true };
const noStores = { games: null, books: null, movies: null };

const shared = (collection: SharedCollection, item: Item, audience: SharedItem["audience"] = "public") => ({ collection, ownerId: owner.userId, audience, item });

function reader(items: ReturnType<typeof shared>[], profile: Profile = owner) {
  return memoryProfileReader({ profiles: [profile], items: { all: items } });
}

const view = (r: ReturnType<typeof reader>, handle: string | null = "owner_x") =>
  render(<ProfilePage handle={handle} reader={r} viewerId={null} sharing={null} stores={noStores} />);

describe("ProfilePage", () => {
  it("shows one message for an unknown handle and an invalid one", async () => {
    const r = reader([]);
    view(r, "nobody");
    expect(await screen.findByText(/No profile here/)).toBeTruthy();
    cleanup();
    view(r, "Bad Handle!");
    expect(await screen.findByText(/No profile here/)).toBeTruthy();
  });

  it("shows tabs only for collections with items, with counts, and no friend button to a visitor", async () => {
    view(reader([shared("games", { id: "g1", title: "Hades" }), shared("games", { id: "g2", title: "Celeste" }), shared("books", { id: "b1", title: "Dune" })]));
    expect(await screen.findByRole("tab", { name: /Games\s*2/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Books\s*1/ })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Movies/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add friend" })).toBeNull();
    expect(screen.getByText("Public profile")).toBeTruthy();
    expect(screen.getByText("Hades")).toBeTruthy();
  });

  it("hides a column no item has a value for, and invents no status", async () => {
    view(reader([shared("games", { id: "g1", title: "Hades", score: 9 }), shared("games", { id: "g2", title: "Celeste", score: 8 })]));
    await screen.findByText("Hades");
    expect(screen.getByText("Score")).toBeTruthy();
    expect(screen.queryByText("Status")).toBeNull();
    expect(screen.queryByText("Tags")).toBeNull();
    // "Backlog" is also the brand in the header: only a status label (not translate="no") counts.
    expect(screen.queryAllByText("Backlog").filter((n) => n.getAttribute("translate") !== "no")).toEqual([]);
  });

  it("shows the review when a row is expanded", async () => {
    view(reader([shared("games", { id: "g1", title: "Hades", review: "Great run after run." })]));
    const row = await screen.findByRole("button", { name: /Hades/ });
    expect(screen.queryByText("Great run after run.")).toBeNull();
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Great run after run.")).toBeTruthy();
  });

  it("lets a signed-in stranger send a friend request", async () => {
    const me: Profile = { userId: "viewer", handle: "viewer_y", displayName: null, isPublic: false };
    const sharing = memorySharingStore({ profile: me, people: [owner] });
    render(
      <PreviewAuthProvider user={{ id: "viewer", email: "v@example.com" }}>
        <ProfilePage handle="owner_x" reader={reader([shared("games", { id: "g1", title: "Hades" })])} viewerId="viewer" sharing={sharing} stores={noStores} />
      </PreviewAuthProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add friend" }));
    const sent = await screen.findByRole("button", { name: "Request sent" });
    expect((sent as HTMLButtonElement).disabled).toBe(true);
    expect(sharing.state.friends.map((f) => f.handle)).toEqual(["owner_x"]);
  });

  describe("as the owner", () => {
    const fields: ShareableField[] = [
      { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
      { field: "score", key: "score", locked: false, defaultFriends: true, defaultPublic: true },
    ];
    const items: Item[] = [
      { id: "g1", title: "Private one", score: 1, visibility: "private" },
      { id: "g2", title: "Friends one", score: 2, visibility: "friends" },
      { id: "g3", title: "Public one", score: 3, visibility: "public" },
    ];

    function setup(isPublic: boolean) {
      const me: Profile = { ...owner, isPublic };
      const sharing = memorySharingStore({ profile: me, fields: { games: fields, books: [], movies: [] }, rules: { games: { friends: ["score"], public: ["score"] }, books: { friends: [], public: [] }, movies: { friends: [], public: [] } } });
      render(
        <PreviewAuthProvider user={{ id: me.userId, email: "o@example.com" }}>
          <ProfilePage handle="owner_x" reader={reader([], me)} viewerId={me.userId} sharing={sharing} stores={{ games: memoryStore(items), books: memoryStore([]), movies: memoryStore([]) }} />
        </PreviewAuthProvider>,
      );
    }

    it("previews as a friend, then as a visitor", async () => {
      setup(true);
      expect(await screen.findByText("Friends one")).toBeTruthy();
      expect(screen.getByText("Public one")).toBeTruthy();
      expect(screen.queryByText("Private one")).toBeNull();
      expect(screen.getByRole("button", { name: "Friend" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Visitor" }));
      await waitFor(() => expect(screen.queryByText("Friends one")).toBeNull());
      expect(screen.getByText("Public one")).toBeTruthy();
    });

    it("tells a private profile's owner that visitors see nothing", async () => {
      setup(false);
      await screen.findByText("Friends one");
      fireEvent.click(screen.getByRole("button", { name: "Visitor" }));
      expect(await screen.findByText(/Your profile is private, so visitors see nothing/)).toBeTruthy();
      expect(screen.queryByText("Public one")).toBeNull();
      expect(screen.queryByRole("tab")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
      expect(openSettings).toHaveBeenCalled();
    });
  });

  it("offers a title search above 12 items and filters by it", async () => {
    const many = Array.from({ length: 13 }, (_, i) => shared("games", { id: `g${i}`, title: i === 4 ? "Zelda" : `Game ${i}` }));
    view(reader(many));
    const box = await screen.findByLabelText<HTMLInputElement>("Search by title");
    fireEvent.change(box, { target: { value: "zel" } });
    await waitFor(() => expect(screen.queryByText("Game 1")).toBeNull());
    expect(screen.getByText("Zelda")).toBeTruthy();
    cleanup();
    view(reader(many.slice(0, 12)));
    await screen.findByText("Game 0");
    expect(screen.queryByLabelText("Search by title")).toBeNull();
  });
});
