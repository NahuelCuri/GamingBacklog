// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./auth";

const session = { user: { id: "u1", email: "me@example.com" } };
const signOut = vi.fn<() => Promise<{ error: Error | null }>>();
let configured = true;

vi.mock("@/lib/supabase", () => ({
  errorMessage: (e: unknown) => String(e),
  getSupabase: () =>
    configured
      ? {
          auth: {
            getSession: async () => ({ data: { session } }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            signOut,
          },
        }
      : null,
}));

function Probe() {
  const { status, user, signOut } = useAuth();
  return (
    <>
      <p>{status + ":" + (user?.email ?? "none")}</p>
      <button type="button" onClick={signOut}>
        Sign out
      </button>
    </>
  );
}
const clickSignOut = () => fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
const renderAuth = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );

beforeEach(() => {
  configured = true;
  signOut.mockReset();
});
afterEach(cleanup);

describe("signOut", () => {
  it("signs the user out", async () => {
    signOut.mockResolvedValue({ error: null });
    renderAuth();
    await screen.findByText("signedIn:me@example.com");
    clickSignOut();
    await screen.findByText("signedOut:none");
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  // Signing out must always leave this device signed out, whatever Supabase says.
  it("signs out here even when Supabase reports an error", async () => {
    signOut.mockResolvedValue({ error: new Error("network") });
    renderAuth();
    await screen.findByText("signedIn:me@example.com");
    clickSignOut();
    await screen.findByText("signedOut:none");
  });

  it("signs out here even when the call throws", async () => {
    signOut.mockRejectedValue(new Error("offline"));
    renderAuth();
    await screen.findByText("signedIn:me@example.com");
    clickSignOut();
    await screen.findByText("signedOut:none");
  });

  it("without Supabase it stays unconfigured", async () => {
    configured = false;
    renderAuth();
    expect(screen.getByText("unconfigured:none")).toBeTruthy();
    clickSignOut();
    await waitFor(() => expect(screen.getByText("unconfigured:none")).toBeTruthy());
  });
});
