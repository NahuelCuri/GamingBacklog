"use client";

// Pending friend requests on the People tab: incoming (Accept / Decline) first, then the ones you sent
// (Cancel). Rows aren't links: the other person's profile may be private. See docs/SHARING_PLAN.md, S9c.
import { accentButton, secondaryButton } from "@/components/ui/Pills";
import type { Friend } from "@/lib/sharing/store";
import type { FriendsApi } from "@/lib/sharing/useSharing";

const row = "flex items-center gap-[13px] rounded-xl border border-wd bg-card px-[14px] py-3";
const heading = "m-0 mb-3 text-[13px] font-semibold tracking-[.04em] text-muted uppercase";
const small = " px-3 py-1.5 text-xs";

export function FriendRequests({ friendsApi }: { friendsApi: FriendsApi }) {
  const { friends, respond, remove } = friendsApi;
  const pending = (friends ?? []).filter((f) => f.status === "pending");
  if (pending.length === 0) return null;
  const ordered = [...pending.filter((f) => f.incoming), ...pending.filter((f) => !f.incoming)];

  const who = (f: Friend) => (
    <div className="min-w-0 flex-1">
      {f.displayName && <div className="truncate text-sm font-semibold">{f.displayName}</div>}
      <div className="truncate font-mono text-[11.5px] text-dim">@{f.handle}</div>
      <div className="text-[11.5px] text-muted">{f.incoming ? "Wants to be friends" : "Request sent"}</div>
    </div>
  );

  return (
    <section aria-label="Requests">
      <h2 className={heading}>Requests</h2>
      <div className="flex flex-col gap-[9px]">
        {ordered.map((f) => (
          <div key={f.userId} className={row}>
            {who(f)}
            {f.incoming ? (
              <>
                <button type="button" aria-label={`Accept @${f.handle}`} onClick={() => void respond(f.userId, true)} className={accentButton + small}>
                  Accept
                </button>
                <button type="button" aria-label={`Decline @${f.handle}`} onClick={() => void respond(f.userId, false)} className={secondaryButton + small}>
                  Decline
                </button>
              </>
            ) : (
              <button type="button" aria-label={`Cancel @${f.handle}`} onClick={() => void remove(f.userId)} className={secondaryButton + small}>
                Cancel
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
