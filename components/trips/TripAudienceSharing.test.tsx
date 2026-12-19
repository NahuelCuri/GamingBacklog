// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memorySharingStore, type MemorySharingState } from "@/lib/sharing/store";
import type { Trip } from "@/lib/trips/model";

const openSettings = vi.fn();
vi.mock("@/components/shell/ShellProvider", () => ({ useShell: () => ({ libs: ["games"], navigate: vi.fn(), openSettings }) }));

const { TripAudienceSharing } = await import("./TripAudienceSharing");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const f = (field: string, kind: "locked" | "friends" | "both" | "none", key = field) => ({
  field,
  key,
  locked: kind === "locked",
  defaultFriends: kind !== "none",
  defaultPublic: kind === "locked" || kind === "both",
});

const tripFields: MemorySharingState["tripFields"] = {
  trips: [f("name", "locked"), f("subtitle", "both"), f("cover", "both")],
  trip_cards: [
    f("title", "locked"), f("type", "locked"), f("status", "friends"), f("priority", "friends"), f("tags", "both"), f("region", "both"),
    f("country", "both"), f("lat", "friends", "loc"), f("notes", "none"), f("source", "friends"), f("start_time", "friends", "startTime"),
    f("duration", "both"), f("day", "both"),
  ],
};

const trip: Trip = { id: "t1", name: "Japan" };

function setup(init: Partial<MemorySharingState> = {}, v = trip) {
  const store = memorySharingStore({ tripFields, ...init });
  const onVisibility = vi.fn();
  render(<TripAudienceSharing store={store} trip={v} onVisibility={onVisibility} />);
  return { store, onVisibility };
}

const box = (label: string, audience: "Friends" | "Public") => screen.getByLabelText<HTMLInputElement>(`${label} (${audience})`);
const chip = (type: string, audience: "Friends" | "Public") => screen.getByRole("button", { name: `Hide ${type} cards (${audience})` });
const pick = (name: string) => fireEvent.click(within(screen.getByRole("radiogroup", { name: "Who can see this" })).getByRole("radio", { name }));
const sorted = (a: string[] | undefined) => (a ?? []).slice().sort();

describe("TripAudienceSharing", () => {
  it("shows the suggestions while nothing is saved", async () => {
    setup();
    await screen.findByText(/Not saved yet/);
    expect(screen.getByText("Always shown: trip name, card title and type.")).toBeTruthy();
    for (const l of ["Status", "Priority", "Tags", "Region / place", "Country", "Location", "Source link", "Start time", "Time to allow", "Day", "Route / subtitle", "Cover image"]) {
      expect(box(l, "Friends").checked, `${l} friends`).toBe(true);
    }
    expect(box("Notes", "Friends").checked).toBe(false);
    const publicOn = ["Tags", "Region / place", "Country", "Time to allow", "Day", "Route / subtitle", "Cover image"];
    for (const l of ["Status", "Priority", "Location", "Source link", "Start time", "Notes", ...publicOn]) {
      expect(box(l, "Public").checked, `${l} public`).toBe(publicOn.includes(l));
    }
    expect((screen.getByLabelText("Dates (Friends)") as HTMLSelectElement).value).toBe("exact");
    expect((screen.getByLabelText("Dates (Public)") as HTMLSelectElement).value).toBe("month");
    expect(chip("Lodging", "Friends").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Lodging", "Public").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Food", "Friends").getAttribute("aria-pressed")).toBe("false");
  });

  it("saves the shown draft before the first share", async () => {
    const { store, onVisibility } = setup();
    await screen.findByText(/Not saved yet/);
    pick("Friends");
    await waitFor(() => expect(onVisibility).toHaveBeenCalledWith("friends"));
    expect(sorted(store.state.tripRules.t1?.friends.trips)).toEqual(["cover", "subtitle"]);
    expect(sorted(store.state.tripRules.t1?.public.trip_cards)).toEqual(["country", "day", "duration", "region", "tags"]);
    expect(store.state.tripSettings.t1?.friends).toEqual({ dateMode: "exact", hiddenCardTypes: ["lodging"] });
    expect(store.state.tripSettings.t1?.public).toEqual({ dateMode: "month", hiddenCardTypes: ["lodging"] });
  });

  it("doesn't change visibility when that save fails", async () => {
    const { store, onVisibility } = setup();
    await screen.findByText(/Not saved yet/);
    store.setTripShareSettings = async () => {
      throw new Error("nope");
    };
    pick("Public");
    expect((await screen.findByRole("alert")).textContent).toBe("nope");
    expect(onVisibility).not.toHaveBeenCalled();
  });

  it("going back to Only me needs no save", async () => {
    const { store, onVisibility } = setup({}, { ...trip, visibility: "friends" });
    await screen.findByText(/Not saved yet/);
    pick("Only me");
    expect(onVisibility).toHaveBeenCalledWith("private");
    expect(store.state.tripRules.t1).toBeUndefined();
  });

  it("saves exactly what was edited, then disables Save", async () => {
    const { store } = setup();
    await screen.findByText(/Not saved yet/);
    fireEvent.click(box("Notes", "Friends"));
    fireEvent.click(box("Status", "Friends"));
    fireEvent.change(screen.getByLabelText("Dates (Public)"), { target: { value: "duration" } });
    fireEvent.click(chip("Food", "Public"));
    fireEvent.click(chip("Lodging", "Friends"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("status");
    expect(sorted(store.state.tripRules.t1?.friends.trip_cards)).toEqual(["country", "day", "duration", "lat", "notes", "priority", "region", "source", "start_time", "tags"]);
    expect(store.state.tripSettings.t1?.public).toEqual({ dateMode: "duration", hiddenCardTypes: ["lodging", "food"] });
    expect(store.state.tripSettings.t1?.friends).toEqual({ dateMode: "exact", hiddenCardTypes: [] });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
    expect(box("Notes", "Friends").checked).toBe(true);
  });

  it("a trip saved with nothing but the name shows nothing ticked and no suggestion", async () => {
    const empty = { friends: { trips: [], trip_cards: [] }, public: { trips: [], trip_cards: [] } };
    setup({
      tripRules: { t1: empty },
      tripSettings: { t1: { friends: { dateMode: "hidden", hiddenCardTypes: [] }, public: { dateMode: "hidden", hiddenCardTypes: [] } } },
    });
    await screen.findByRole("button", { name: "Save" });
    expect(screen.queryByText(/Suggested/)).toBeNull();
    for (const b of screen.getAllByRole<HTMLInputElement>("checkbox")) expect(b.checked).toBe(false);
    expect((screen.getByLabelText("Dates (Friends)") as HTMLSelectElement).value).toBe("hidden");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the notice for a private profile only", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Open Settings" }));
    expect(openSettings).toHaveBeenCalledWith("profile");
    cleanup();
    setup({ profile: { userId: "me", handle: "me_user", displayName: null, isPublic: true } });
    await screen.findByText(/Not saved yet/);
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
  });
});
