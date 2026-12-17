"use client";

// Consent screen for Supabase's OAuth server (Authentication → OAuth Server → Authorization Path):
// an app such as Claude asks to use this Backlog through the MCP Edge Function. Signed-in only
// (AuthGate); people not on the function's allow-list are told it's private before they approve.
import { useEffect, useState } from "react";
import { accentButton, secondaryButton } from "@/components/ui/Pills";
import { useAuth } from "@/lib/auth";
import { decideAuthorization, loadAuthorization, type AuthorizationDetails } from "@/lib/oauth";
import { errorMessage } from "@/lib/supabase";
import { useSearchParam } from "@/lib/hooks/useSearchParam";

type Details = AuthorizationDetails;
type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "private" }
  | { kind: "ask"; details: Details }
  | { kind: "leaving" };

const MISSING: State = { kind: "error", message: "This link is missing its authorization request." };
const LOADING: State = { kind: "loading" };

export function OAuthConsent() {
  const { user } = useAuth();
  // undefined until the URL is read on the client (the prerender shows loading), null when it has no id.
  const id = useSearchParam("authorization_id");
  // Each result carries the request it answers.
  const [result, setResult] = useState<{ id: string; state: State } | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    // Never rejects: every failure becomes the error state.
    loadAuthorization(id).then(
      (pending) => {
        if (!live) return;
        // Approved before: straight back to the app.
        if (pending.kind === "redirect") {
          setResult({ id, state: { kind: "leaving" } });
          window.location.replace(pending.url);
          return;
        }
        setResult({ id, state: pending });
      },
      (e: unknown) => live && setResult({ id, state: { kind: "error", message: errorMessage(e) } }),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const state = id === null ? MISSING : !id || result?.id !== id ? LOADING : result.state;

  const decide = async (approve: boolean) => {
    if (!id) return;
    setResult({ id, state: { kind: "leaving" } });
    try {
      window.location.replace(await decideAuthorization(id, approve));
    } catch (e) {
      setResult({ id, state: { kind: "error", message: errorMessage(e) } });
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-[420px] max-w-full rounded-2xl border border-wf bg-surface px-7 pt-[30px] pb-[26px]">
        <div className="mb-4 flex items-baseline gap-[9px]">
          <span translate="no" className="text-xl font-bold tracking-[-.02em]">Backlog</span>
          <span className="font-mono text-[11px] text-dim">{"// connect an app"}</span>
        </div>

        {(state.kind === "loading" || state.kind === "leaving") && (
          <div aria-busy="true" className="font-mono text-xs text-dim motion-safe:animate-pulse">
            {state.kind === "loading" ? "loading…" : "Returning to the app…"}
          </div>
        )}

        {state.kind === "error" && (
          <div role="alert" className="text-[13px] leading-[1.6] text-neg">
            {state.message}
          </div>
        )}

        {state.kind === "private" && (
          <>
            <div className="mb-1.5 text-base font-bold">This connector is private</div>
            <div className="mb-5 text-[13px] leading-[1.6] text-muted">Only its owner can connect apps to it.</div>
            <button type="button" onClick={() => decide(false)} className={secondaryButton + " w-full rounded-[10px] p-3 text-sm"}>
              Go back
            </button>
          </>
        )}

        {state.kind === "ask" && (
          <>
            <div className="mb-1.5 text-base font-bold">
              <span translate="no">{state.details.client.name || "An app"}</span> <span>wants to use your Backlog</span>
            </div>
            <div className="mb-4 text-[13px] leading-[1.6] text-muted">It will be able to read, add, edit and delete items in every library.</div>
            <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
              <dt className="text-dim">Account</dt>
              <dd translate="no" className="truncate text-text2">{user?.email}</dd>
              <dt className="text-dim">Returns to</dt>
              <dd translate="no" className="truncate font-mono text-text2">{new URL(state.details.redirect_uri).host}</dd>
            </dl>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => decide(false)} className={secondaryButton + " flex-1 rounded-[10px] p-3 text-sm"}>
                Deny
              </button>
              <button type="button" onClick={() => decide(true)} className={accentButton + " flex-1 rounded-[10px] p-3 text-sm font-bold"}>
                Allow
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
