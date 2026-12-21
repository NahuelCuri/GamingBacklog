// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useFriends } from "@/lib/sharing/useSharing";
import { memorySharingStore, type Friend, type Profile } from "@/lib/sharing/store";
import { FriendRequests } from "./FriendRequests";

afterEach(cleanup);

const person = (userId: string, handle: string): Profile => ({ userId, handle, displayName: null, isPublic: true });
const people = [person("a", "anna"), person("b", "bob"), person("c", "cara")];
const friend = (userId: string, handle: string, status: Friend["status"], incoming: boolean): Friend => ({ userId, handle, displayName: null, status, incoming });
// Seeded out of order on purpose.
const seeded = () => [friend("b", "bob", "accepted", false), friend("c", "cara", "pending", false), friend("a", "anna", "pending", true)];

function Harness({ store }: { store: ReturnType<typeof memorySharingStore> }) {
  const api = useFriends(store);
  return (
    <>
      <FriendRequests friendsApi={api} />
      <div data-testid="loaded">{api.friends ? "yes" : "no"}</div>
    </>
  );
}

async function setup(friends: Friend[] = seeded()) {
  const store = memorySharingStore({ people, friends });
  render(<Harness store={store} />);
  await waitFor(() => expect(screen.getByTestId("loaded").textContent).toBe("yes"));
  return store;
}

const handles = () => screen.queryAllByText(/^@[a-z_]+$/).map((n) => n.textContent);

describe("FriendRequests", () => {
  it("lists incoming before outgoing, and leaves out accepted friends", async () => {
    await setup();
    expect(handles()).toEqual(["@anna", "@cara"]);
    expect(screen.getByLabelText("Accept @anna")).toBeTruthy();
    expect(screen.getByLabelText("Decline @anna")).toBeTruthy();
    expect(screen.getByLabelText("Cancel @cara")).toBeTruthy();
    expect(screen.getByText("Wants to be friends")).toBeTruthy();
    expect(screen.getByText("Request sent")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("accepts an incoming request: the row leaves Requests", async () => {
    const store = await setup();
    fireEvent.click(screen.getByLabelText("Accept @anna"));
    await waitFor(() => expect(handles()).toEqual(["@cara"]));
    expect(store.state.friends.find((f) => f.handle === "anna")?.status).toBe("accepted");
  });

  it("declines an incoming request", async () => {
    const store = await setup();
    fireEvent.click(screen.getByLabelText("Decline @anna"));
    await waitFor(() => expect(handles()).toEqual(["@cara"]));
    expect(store.state.friends.some((f) => f.handle === "anna")).toBe(false);
  });

  it("cancels an outgoing request", async () => {
    await setup();
    fireEvent.click(screen.getByLabelText("Cancel @cara"));
    await waitFor(() => expect(handles()).toEqual(["@anna"]));
  });

  it("renders nothing with no pending entries", async () => {
    await setup([friend("b", "bob", "accepted", false)]);
    expect(screen.queryByRole("region", { name: "Requests" })).toBeNull();
    expect(screen.queryByText("Requests")).toBeNull();
  });
});
