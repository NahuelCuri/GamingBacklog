// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { memorySharingStore, type Friend, type Profile } from "@/lib/sharing/store";
import { FriendsSection } from "./FriendsSection";

afterEach(cleanup);

const person = (userId: string, handle: string): Profile => ({ userId, handle, displayName: null, isPublic: true });
const people = [person("a", "anna"), person("b", "bob"), person("c", "cara"), person("d", "dave"), person("e", "erin")];
const friend = (userId: string, handle: string, status: Friend["status"], incoming: boolean): Friend => ({ userId, handle, displayName: null, status, incoming });
// Seeded out of order on purpose.
const seeded = () => [friend("b", "bob", "accepted", false), friend("c", "cara", "pending", false), friend("a", "anna", "pending", true)];

async function setup(friends: Friend[] = seeded()) {
  const store = memorySharingStore({ people, friends });
  render(<FriendsSection store={store} />);
  await screen.findByLabelText("Friend's handle");
  return store;
}

const handles = () => screen.queryAllByText(/^@[a-z_]+$/).map((n) => n.textContent);

describe("FriendsSection", () => {
  it("lists incoming, accepted, then outgoing, with the right buttons", async () => {
    await setup();
    await waitFor(() => expect(handles()).toEqual(["@anna", "@bob", "@cara"]));
    expect(screen.getByLabelText("Accept @anna")).toBeTruthy();
    expect(screen.getByLabelText("Decline @anna")).toBeTruthy();
    expect(screen.getByLabelText("Remove @bob")).toBeTruthy();
    expect(screen.getByLabelText("Cancel @cara")).toBeTruthy();
    expect(screen.getByText("Wants to be friends")).toBeTruthy();
    expect(screen.getByText("Request sent")).toBeTruthy();
  });

  it("links an accepted friend's handle to their profile, and no pending one", async () => {
    await setup();
    const bob = await screen.findByRole("link", { name: "@bob" });
    expect(bob.getAttribute("href")).toBe("/GamingBacklog/u/?h=bob");
    expect(screen.queryByRole("link", { name: "@anna" })).toBeNull();
    expect(screen.queryByRole("link", { name: "@cara" })).toBeNull();
  });

  it("accepts an incoming request", async () => {
    const store = await setup();
    fireEvent.click(await screen.findByLabelText("Accept @anna"));
    await waitFor(() => expect(screen.getByLabelText("Remove @anna")).toBeTruthy());
    expect(store.state.friends.find((f) => f.handle === "anna")?.status).toBe("accepted");
  });

  it("declines an incoming request", async () => {
    await setup();
    fireEvent.click(await screen.findByLabelText("Decline @anna"));
    await waitFor(() => expect(handles()).toEqual(["@bob", "@cara"]));
  });

  it("cancels an outgoing request", async () => {
    await setup();
    fireEvent.click(await screen.findByLabelText("Cancel @cara"));
    await waitFor(() => expect(handles()).toEqual(["@anna", "@bob"]));
  });

  it("removes a friend only on the second click", async () => {
    await setup();
    const btn = await screen.findByLabelText("Remove @bob");
    fireEvent.click(btn);
    expect(btn.textContent).toBe("Remove?");
    fireEvent.blur(btn);
    expect(btn.textContent).toBe("Remove");
    expect(handles()).toContain("@bob");
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(handles()).not.toContain("@bob"));
  });

  it("handles adding by handle", async () => {
    await setup();
    const input = await screen.findByLabelText<HTMLInputElement>("Friend's handle");
    const add = screen.getByRole("button", { name: "Add" });
    const status = screen.getByRole("status");
    expect((add as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "nobody" } });
    fireEvent.click(add);
    await waitFor(() => expect(status.textContent).toBe("No one has that handle."));
    expect(input.value).toBe("nobody");

    fireEvent.change(input, { target: { value: "me_user" } });
    fireEvent.click(add);
    await waitFor(() => expect(status.textContent).toBe("That's your own handle."));
    expect(input.value).toBe("me_user");

    fireEvent.change(input, { target: { value: "dave" } });
    fireEvent.click(add);
    await waitFor(() => expect(status.textContent).toBe("Request sent to @dave."));
    expect(input.value).toBe("");
    expect(within(document.body).getByLabelText("Cancel @dave")).toBeTruthy();
  });

  it("accepts when they already asked", async () => {
    await setup();
    const input = await screen.findByLabelText<HTMLInputElement>("Friend's handle");
    fireEvent.change(input, { target: { value: "anna" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("are now friends"));
    expect(screen.getByLabelText("Remove @anna")).toBeTruthy();
  });

  it("shows the empty text", async () => {
    await setup([]);
    expect(await screen.findByText("No friends yet. Add someone by their handle.")).toBeTruthy();
  });
});
