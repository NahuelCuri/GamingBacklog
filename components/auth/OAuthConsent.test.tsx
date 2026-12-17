// @vitest-environment jsdom
// The MCP's OAuth consent screen: what it shows for each answer about the request, and where it sends the browser.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingAuthorization } from "@/lib/oauth";
import { OAuthConsent } from "./OAuthConsent";

const oauth = vi.hoisted(() => ({ loadAuthorization: vi.fn(), decideAuthorization: vi.fn() }));
vi.mock("@/lib/oauth", () => oauth);
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1", email: "me@example.com" } }) }));

const realLocation = Object.getOwnPropertyDescriptor(window, "location");
let replace: ReturnType<typeof vi.fn>;
/** Opens the page at `search`; leaving (location.replace) is recorded instead of navigating. */
function at(search: string) {
  replace = vi.fn();
  Object.defineProperty(window, "location", { configurable: true, value: { search, replace, href: "http://localhost/oauth/consent/" + search } });
}

const ask: PendingAuthorization = { kind: "ask", details: { client: { name: "Claude", uri: "https://claude.ai" }, redirect_uri: "https://claude.ai/api/callback", scope: "" } };
const settle = () => act(async () => {});

beforeEach(() => {
  oauth.loadAuthorization.mockReset();
  oauth.decideAuthorization.mockReset();
});
afterEach(() => {
  cleanup();
  if (realLocation) Object.defineProperty(window, "location", realLocation);
});

describe("OAuth consent", () => {
  it("says the link is broken when it has no authorization id, without asking the server", async () => {
    at("");
    render(<OAuthConsent />);
    await settle();
    expect(screen.getByRole("alert").textContent).toMatch(/missing its authorization request/);
    expect(oauth.loadAuthorization).not.toHaveBeenCalled();
  });

  it("goes straight back to the app when the request was approved before", async () => {
    at("?authorization_id=a1");
    oauth.loadAuthorization.mockResolvedValue({ kind: "redirect", url: "https://claude.ai/back?code=1" });
    render(<OAuthConsent />);
    await settle();
    expect(oauth.loadAuthorization).toHaveBeenCalledWith("a1");
    expect(replace).toHaveBeenCalledWith("https://claude.ai/back?code=1");
    expect(screen.getByText("Returning to the app…")).toBeTruthy();
  });

  it("asks, and Allow sends the decision for this request and leaves to where the server says", async () => {
    at("?authorization_id=a1");
    oauth.loadAuthorization.mockResolvedValue(ask);
    oauth.decideAuthorization.mockResolvedValue("https://claude.ai/api/callback?code=2");
    render(<OAuthConsent />);
    expect(screen.getByText("loading…")).toBeTruthy();
    await settle();
    expect(screen.getByText("Claude")).toBeTruthy();
    expect(screen.getByText("claude.ai")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await settle();
    expect(oauth.decideAuthorization).toHaveBeenCalledWith("a1", true);
    expect(replace).toHaveBeenCalledWith("https://claude.ai/api/callback?code=2");
  });

  it("tells someone off the allow-list it's private; Go back denies", async () => {
    at("?authorization_id=a1");
    oauth.loadAuthorization.mockResolvedValue({ kind: "private" });
    oauth.decideAuthorization.mockResolvedValue("https://claude.ai/api/callback?error=access_denied");
    render(<OAuthConsent />);
    await settle();
    expect(screen.getByText("This connector is private")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    await settle();
    expect(oauth.decideAuthorization).toHaveBeenCalledWith("a1", false);
  });

  it("shows why when the request can't be loaded", async () => {
    at("?authorization_id=a1");
    oauth.loadAuthorization.mockRejectedValue(new Error("authorization expired"));
    render(<OAuthConsent />);
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("authorization expired");
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows why when the decision fails, and stays", async () => {
    at("?authorization_id=a1");
    oauth.loadAuthorization.mockResolvedValue(ask);
    oauth.decideAuthorization.mockRejectedValue(new Error("network down"));
    render(<OAuthConsent />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("network down");
    expect(replace).not.toHaveBeenCalled();
  });

  it("prerenders as loading, not as a broken link", () => {
    at("");
    expect(renderToString(<OAuthConsent />)).toContain("loading…");
  });
});
