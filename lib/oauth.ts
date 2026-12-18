// Supabase OAuth server calls for the consent screen (components/auth/OAuthConsent.tsx):
// an app such as Claude asks to use this Backlog through the MCP Edge Function.
import { getSupabase } from "@/lib/supabase";

export type AuthorizationDetails = { client: { name: string; uri: string }; redirect_uri: string; scope: string };

/** Approved before: go straight back. Otherwise ask, unless the user isn't on the MCP allow-list. */
export type PendingAuthorization =
  | { kind: "redirect"; url: string }
  | { kind: "private" }
  | { kind: "ask"; details: AuthorizationDetails };

function client() {
  const sb = getSupabase();
  if (!sb) throw new Error("Sign-in isn't available here.");
  return sb;
}

/** Whether the MCP function lets this user in; the function's check is the real gate. */
async function mcpAccess(token: string): Promise<boolean> {
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/mcp/access`, {
    headers: { Authorization: `Bearer ${token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
  });
  if (!res.ok) throw new Error(`The connector didn't answer (${res.status}).`);
  const body: unknown = await res.json();
  return !!body && typeof body === "object" && "allowed" in body && body.allowed === true;
}

/** What the consent screen should show for this request. Throws on a failed call. */
export async function loadAuthorization(id: string): Promise<PendingAuthorization> {
  const sb = client();
  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(id);
  if (error) throw error;
  if ("redirect_url" in data) return { kind: "redirect", url: data.redirect_url };
  const token = (await sb.auth.getSession()).data.session?.access_token;
  if (!token || !(await mcpAccess(token))) return { kind: "private" };
  return { kind: "ask", details: data };
}

/** Approves or denies; returns the URL to send the browser back to. Throws on a failed call. */
export async function decideAuthorization(id: string, approve: boolean): Promise<string> {
  const sb = client();
  const { data, error } = approve
    ? await sb.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await sb.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
  if (error) throw error;
  return data.redirect_url;
}
