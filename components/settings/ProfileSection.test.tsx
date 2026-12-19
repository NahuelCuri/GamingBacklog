// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { memorySharingStore, type Profile } from "@/lib/sharing/store";
import { ProfileSection } from "./ProfileSection";

afterEach(cleanup);

const takenOne: Profile = { userId: "u2", handle: "taken_one", displayName: null, isPublic: true };

async function setup() {
  const store = memorySharingStore({ people: [takenOne] });
  render(<ProfileSection store={store} />);
  const handle = await screen.findByLabelText<HTMLInputElement>("Handle");
  return { store, handle };
}

describe("ProfileSection", () => {
  it("renders the handle", async () => {
    const { handle } = await setup();
    expect(handle.value).toBe("me_user");
  });

  it("links to the public profile page", async () => {
    await setup();
    expect(screen.getByRole("link", { name: "View public profile →" }).getAttribute("href")).toBe("/GamingBacklog/u/?h=me_user");
  });

  it("rejects an invalid handle and leaves the profile alone", async () => {
    const { store, handle } = await setup();
    fireEvent.change(handle, { target: { value: "Bad Handle!" } });
    fireEvent.blur(handle);
    expect(await screen.findByText("Use 3–20 lowercase letters, numbers or _.")).toBeTruthy();
    expect(store.state.profile.handle).toBe("me_user");
    expect(handle.value).toBe("Bad Handle!");
  });

  it("reports a taken handle", async () => {
    const { handle } = await setup();
    fireEvent.change(handle, { target: { value: "taken_one" } });
    fireEvent.blur(handle);
    expect(await screen.findByText("That handle is taken.")).toBeTruthy();
    expect(handle.value).toBe("taken_one");
  });

  it("saves a normalized handle on Enter", async () => {
    const { store, handle } = await setup();
    fireEvent.change(handle, { target: { value: " New_One " } });
    fireEvent.keyDown(handle, { key: "Enter" });
    await waitFor(() => expect(store.state.profile.handle).toBe("new_one"));
    await waitFor(() => expect(handle.value).toBe("new_one"));
  });

  it("saves null when the display name is cleared", async () => {
    const store = memorySharingStore({ people: [takenOne], profile: { userId: "me", handle: "me_user", displayName: "Me", isPublic: false } });
    render(<ProfileSection store={store} />);
    const name = await screen.findByLabelText<HTMLInputElement>("Display name");
    expect(name.value).toBe("Me");
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.blur(name);
    await waitFor(() => expect(store.state.profile.displayName).toBeNull());
  });

  it("toggles the public switch", async () => {
    const { store } = await setup();
    const sw = screen.getByRole("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
    expect(store.state.profile.isPublic).toBe(true);
  });

  it("shows the error box when saving fails", async () => {
    const store = memorySharingStore();
    store.updateProfile = async () => {
      throw new Error("boom");
    };
    render(<ProfileSection store={store} />);
    fireEvent.click(await screen.findByRole("switch"));
    expect(await screen.findByText(/boom/)).toBeTruthy();
  });
});
