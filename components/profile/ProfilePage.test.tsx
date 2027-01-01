// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/lib/collection/types";
import { memoryStore } from "@/lib/data/store";
import type { Trip, TripCard } from "@/lib/trips/model";
import { memoryTripStore } from "@/lib/trips/store";
import { PreviewAuthProvider } from "@/lib/auth";
import {
  memoryProfileReader,
  memorySharingStore,
  type Profile,
  type SharedCollection,
  type SharedItem,
  type SharedTrip,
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

  describe("t= picks the tab", () => {
    afterEach(() => window.history.replaceState(null, "", "/"));
    const both = () => reader([shared("games", { id: "g1", title: "Hades" }), shared("books", { id: "b1", title: "Dune" })]);

    it("opens Books when the owner shares books", async () => {
      window.history.replaceState(null, "", "/u/?h=owner_x&t=books");
      view(both());
      expect(await screen.findByText("Dune")).toBeTruthy();
      expect(screen.getByRole("tab", { name: /Books/ }).getAttribute("aria-selected")).toBe("true");
      expect(screen.queryByText("Hades")).toBeNull();
    });

    it("falls back to the first tab when that tab has nothing", async () => {
      window.history.replaceState(null, "", "/u/?h=owner_x&t=movies");
      view(both());
      expect(await screen.findByText("Hades")).toBeTruthy();
      expect(screen.getByRole("tab", { name: /Games/ }).getAttribute("aria-selected")).toBe("true");
    });
  });

  describe("back link", () => {
    afterEach(() => window.history.replaceState(null, "", "/"));
    const viewSignedIn = (handle = "owner_x") =>
      render(
        <PreviewAuthProvider user={{ id: "viewer", email: "v@example.com" }}>
          <ProfilePage handle={handle} reader={reader([shared("games", { id: "g1", title: "Hades" }), shared("books", { id: "b1", title: "Dune" })])} viewerId="viewer" sharing={null} stores={noStores} />
        </PreviewAuthProvider>,
      );
    const backLinks = () => screen.queryAllByRole("link", { name: /^←|Back to/ });
    // next/link drops the trailing slash here: the app's trailingSlash setting isn't loaded in tests.
    const target = (a: HTMLElement) => (a.getAttribute("href") ?? "").replace(/(?<=.)\/(?=\?|$)/, "");

    it.each([
      ["t=games&from=people", "← Games", "/games?view=people"],
      ["t=games", "← Games", "/games"],
      ["t=trips", "← Trips", "/trips"],
      ["t=trips&from=people", "← Trips", "/trips"],
      ["", "← Libraries", "/"],
      ["t=expenses&from=people", "← Libraries", "/"],
    ])("for %j is %s to %s", async (query, label, href) => {
      window.history.replaceState(null, "", "/u/?h=owner_x&" + query);
      viewSignedIn();
      await screen.findByRole("tab", { name: /Games/ });
      expect(backLinks()).toHaveLength(1);
      expect(backLinks()[0].textContent).toBe(label);
      expect(target(backLinks()[0])).toBe(href);
    });

    it("isn't there signed out", async () => {
      window.history.replaceState(null, "", "/u/?h=owner_x&t=games");
      view(reader([shared("games", { id: "g1", title: "Hades" })]));
      await screen.findByText("Hades");
      expect(backLinks()).toEqual([]);
    });

    it("stays the same after switching tabs", async () => {
      window.history.replaceState(null, "", "/u/?h=owner_x&t=games&from=people");
      viewSignedIn();
      fireEvent.click(await screen.findByRole("tab", { name: /Books/ }));
      expect(screen.getByText("Dune")).toBeTruthy();
      expect(backLinks()[0].textContent).toBe("← Games");
      expect(target(backLinks()[0])).toBe("/games?view=people");
    });

    it("is the only way back from a missing profile when signed in", async () => {
      viewSignedIn("nobody");
      await screen.findByText(/No profile here/);
      expect(backLinks().map((a) => a.textContent)).toEqual(["← Libraries"]);
    });

    it("leaves a missing profile its own way back when signed out", async () => {
      view(reader([]), "nobody");
      await screen.findByText(/No profile here/);
      expect(backLinks().map((a) => a.textContent)).toEqual(["Back to Backlog"]);
    });
  });

  it("shows the review when a row is expanded", async () => {
    view(reader([shared("games", { id: "g1", title: "Hades", review: "Great run after run." })]));
    const row = await screen.findByRole("button", { name: /Hades/ });
    expect(screen.queryByText("Great run after run.")).toBeNull();
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Great run after run.")).toBeTruthy();
  });

  it("covers a spoiler in a shared review", async () => {
    view(reader([shared("games", { id: "g1", title: "Hades", review: "At the **end** >!he gets out!<." })]));
    fireEvent.click(await screen.findByRole("button", { name: /Hades/ }));
    expect(screen.getByRole("button", { name: "Spoiler, show" }).textContent).toBe("he gets out");
    expect(screen.getByText("end").tagName).toBe("STRONG");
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

  describe("an accepted friend", () => {
    const me: Profile = { userId: "viewer", handle: "viewer_y", displayName: null, isPublic: false };
    const setup = () => {
      const sharing = memorySharingStore({ profile: me, people: [owner], friends: [{ userId: "owner", handle: "owner_x", displayName: "Owner X", status: "accepted", incoming: false }] });
      render(
        <PreviewAuthProvider user={{ id: "viewer", email: "v@example.com" }}>
          <ProfilePage handle="owner_x" reader={reader([shared("games", { id: "g1", title: "Hades" })])} viewerId="viewer" sharing={sharing} stores={noStores} />
        </PreviewAuthProvider>,
      );
      return sharing;
    };

    it("is removed only on the second click", async () => {
      const sharing = setup();
      const btn = await screen.findByRole("button", { name: "Remove friend" });
      fireEvent.click(btn);
      expect(btn.textContent).toBe("Remove?");
      expect(sharing.state.friends).toHaveLength(1);
      fireEvent.click(btn);
      expect(await screen.findByRole("button", { name: "Add friend" })).toBeTruthy();
      expect(sharing.state.friends).toEqual([]);
    });

    it("disarms on blur", async () => {
      const sharing = setup();
      const btn = await screen.findByRole("button", { name: "Remove friend" });
      fireEvent.click(btn);
      expect(btn.textContent).toBe("Remove?");
      fireEvent.blur(btn);
      expect(btn.textContent).toBe("Remove friend");
      expect(sharing.state.friends).toHaveLength(1);
    });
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
      expect(openSettings).toHaveBeenCalledWith("profile");
    });
  });

  describe("trips", () => {
    const trip: Trip = { id: "t1", name: "Japan", subtitle: "Spring", start: "2027-05-03", end: "2027-05-12", dayCount: 10 };
    const card = (id: string, title: string, day: number | null, order: number): TripCard => ({ id, trip: "t1", title, type: "place", status: "booked", day, order });
    const cards = [card("c1", "Fushimi Inari", 1, 0), card("c2", "Ramen", 2, 1), card("c3", "Rail pass", null, 2)];
    const sharedTrip: SharedTrip & { ownerId: string } = { ownerId: owner.userId, audience: "friends", dateMode: "exact", trip, cards };

    it("shows a Trips tab with the date line and the cards grouped by day", async () => {
      render(<ProfilePage handle="owner_x" reader={memoryProfileReader({ profiles: [owner], trips: [sharedTrip] })} viewerId={null} sharing={null} stores={noStores} />);
      expect(await screen.findByRole("tab", { name: /Trips\s*1/ })).toBeTruthy();
      expect(screen.getByText("Japan")).toBeTruthy();
      expect(screen.getByText(/May 3 – 12, 2027 · 10 days/)).toBeTruthy();
      expect(screen.getByText("Day 1")).toBeTruthy();
      expect(screen.getByText("Day 2")).toBeTruthy();
      expect(screen.getByText("Not scheduled")).toBeTruthy();
      expect(screen.getByText("Fushimi Inari")).toBeTruthy();
      expect(screen.getByText("Shared with friends")).toBeTruthy();
    });

    it("has no tab when no trips are shared", async () => {
      view(reader([shared("games", { id: "g1", title: "Hades" })]));
      await screen.findByText("Hades");
      expect(screen.queryByRole("tab", { name: /Trips/ })).toBeNull();
    });

    describe("as the owner", () => {
      const tripFields = {
        trips: [{ field: "name", key: "name", locked: true, defaultFriends: true, defaultPublic: true }],
        trip_cards: [
          { field: "title", key: "title", locked: true, defaultFriends: true, defaultPublic: true },
          { field: "type", key: "type", locked: true, defaultFriends: true, defaultPublic: true },
          { field: "sort_order", key: "order", locked: true, defaultFriends: true, defaultPublic: true },
        ],
      };
      const mine: Trip[] = [
        { id: "m1", name: "Mine", start: "2027-05-03", end: "2027-05-12", visibility: "public" },
        { id: "other", name: "Theirs", visibility: "public" },
      ];
      const mineCards: TripCard[] = [{ id: "k1", trip: "m1", title: "Pier", type: "place", status: "idea", order: 0 }];

      it("previews the trip per audience and leaves out trips shared with the owner", async () => {
        const sharing = memorySharingStore({
          profile: owner,
          tripFields,
          tripSettings: { m1: { friends: { dateMode: "exact", hiddenCardTypes: [] }, public: { dateMode: "month", hiddenCardTypes: [] } } },
          tripRules: { m1: { friends: { trips: [], trip_cards: [] }, public: { trips: [], trip_cards: [] } } },
        });
        const trips = memoryTripStore({ trips: mine, cards: mineCards }, { people: [{ trip: "other", user: "someone", email: "s@example.com", role: "owner" }] });
        render(
          <PreviewAuthProvider user={{ id: owner.userId, email: "o@example.com" }}>
            <ProfilePage
              handle="owner_x"
              reader={reader([], owner)}
              viewerId={owner.userId}
              sharing={sharing}
              stores={{ games: memoryStore([]), books: memoryStore([]), movies: memoryStore([]) }}
              trips={trips}
            />
          </PreviewAuthProvider>,
        );
        expect(await screen.findByText("Mine")).toBeTruthy();
        expect(screen.queryByText("Theirs")).toBeNull();
        expect(screen.getByText(/May 3 – 12, 2027 · 10 days/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Visitor" }));
        expect(await screen.findByText(/May 2027 · 10 days/)).toBeTruthy();
        expect(screen.queryByText(/May 3 – 12/)).toBeNull();
      });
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
