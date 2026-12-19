"use client";

import { useState } from "react";
import { Eyebrow } from "@/components/ui/Modal";
import { accentButton, dangerButton, secondaryButton, textInput } from "@/components/ui/Pills";
import { withBase } from "@/lib/paths";
import { useFriends } from "@/lib/sharing/useSharing";
import type { Friend, SharingStore } from "@/lib/sharing/store";

const row = "flex items-center gap-[13px] rounded-xl border border-wd bg-card px-[14px] py-3";
const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const small = " px-3 py-1.5 text-xs";

export function FriendsSection({ store }: { store: SharingStore }) {
  const { friends, error, request, respond, remove } = useFriends(store);
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [armed, setArmed] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, "");
    if (!h || busy) return;
    setBusy(true);
    const result = await request(h);
    setBusy(false);
    if (result === "pending") {
      setMessage(`Request sent to @${h.toLowerCase()}.`);
      setHandle("");
    } else if (result === "accepted") {
      setMessage(`You and @${h.toLowerCase()} are now friends.`);
      setHandle("");
    } else if (result === "not_found") setMessage("No one has that handle.");
    else if (result === "self") setMessage("That's your own handle.");
    else setMessage("");
  };

  const who = (f: Friend) => (
    <div className="min-w-0 flex-1">
      {f.displayName && <div className="truncate text-sm font-semibold">{f.displayName}</div>}
      {f.status === "accepted" ? (
        <a href={withBase("/u/?h=" + f.handle)} className="block truncate font-mono text-[11.5px] text-dim hover:text-accent hover:underline">
          @{f.handle}
        </a>
      ) : (
        <div className="truncate font-mono text-[11.5px] text-dim">@{f.handle}</div>
      )}
      {f.status === "pending" && <div className="text-[11.5px] text-muted">{f.incoming ? "Wants to be friends" : "Request sent"}</div>}
    </div>
  );

  return (
    <div className="mb-5">
      <Eyebrow>Friends</Eyebrow>
      <form onSubmit={(e) => void submit(e)} className="flex gap-2">
        <input
          aria-label="Friend's handle"
          className={textInput}
          placeholder="Their handle, e.g. maria_g"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <button type="submit" disabled={!handle.trim() || busy} className={accentButton + " shrink-0 px-4 text-[13px]"}>
          Add
        </button>
      </form>
      <div role="status" className="mt-1.5 mb-2.5 min-h-4 text-[11.5px] text-muted">
        {message}
      </div>

      {error && <div className={errorBox + " mb-2.5"}>{error}</div>}

      {friends && !friends.length && <div className="text-xs text-dim">No friends yet. Add someone by their handle.</div>}
      <div className="flex flex-col gap-[9px]">
        {friends?.map((f) => (
          <div key={f.userId} className={row}>
            {who(f)}
            {f.status === "pending" && f.incoming && (
              <>
                <button type="button" aria-label={`Accept @${f.handle}`} onClick={() => void respond(f.userId, true)} className={accentButton + small}>
                  Accept
                </button>
                <button type="button" aria-label={`Decline @${f.handle}`} onClick={() => void respond(f.userId, false)} className={secondaryButton + small}>
                  Decline
                </button>
              </>
            )}
            {f.status === "accepted" && (
              <button
                type="button"
                aria-label={`Remove @${f.handle}`}
                onClick={() => {
                  if (armed === f.userId) {
                    setArmed(null);
                    void remove(f.userId);
                  } else setArmed(f.userId);
                }}
                onBlur={() => setArmed((a) => (a === f.userId ? null : a))}
                className={dangerButton(armed === f.userId) + " rounded-[9px]" + small}
              >
                {armed === f.userId ? "Remove?" : "Remove"}
              </button>
            )}
            {f.status === "pending" && !f.incoming && (
              <button type="button" aria-label={`Cancel @${f.handle}`} onClick={() => void remove(f.userId)} className={secondaryButton + small}>
                Cancel
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
