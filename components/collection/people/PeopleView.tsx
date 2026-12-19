"use client";

// The People tab: your own card as friends see it (edited in place, with what friends actually
// see and "Change all"), your friends' cards, and a search for public profiles. Friends can be
// added or accepted here. See docs/SHARING_PLAN.md, S8 and S9.
import { useMemo, useState, type FormEvent } from "react";
import { accentButton, secondaryButton } from "@/components/ui/Pills";
import { withBase } from "@/lib/paths";
import { buildCard } from "@/lib/sharing/cards";
import { SHARED_COLLECTIONS, type Friend, type ProfileReader, type SharedCollection, type SharingStore } from "@/lib/sharing/store";
import { useFriends, useLibrarySharing, useOwnCard, type FriendsApi, usePeople, useProfile, useProfileSearch } from "@/lib/sharing/useSharing";
import { useCollectionCtx } from "../CollectionContext";
import { CardEditor } from "../sharing/CardEditor";
import { PersonCard } from "./PersonCard";
import { ShareStatus } from "./ShareStatus";

const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const heading = "m-0 mb-3 text-[13px] font-semibold tracking-[.04em] text-muted uppercase";
const small = " px-3 py-1.5 text-xs";
const grid = "grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr))]";

export function PeopleView({ store, reader }: { store: SharingStore; reader: ProfileReader }) {
  const { collection } = useCollectionCtx();
  const c = SHARED_COLLECTIONS.find((x) => x === collection) ?? null;
  if (!c) return null;
  return <People store={store} reader={reader} c={c} />;
}

const profileHref = (handle: string, c: SharedCollection) => withBase(`/u/?h=${handle}&t=${c}`);

function People({ store, reader, c }: { store: SharingStore; reader: ProfileReader; c: SharedCollection }) {
  const { cfg, items } = useCollectionCtx();
  const [editing, setEditing] = useState(false);
  const lib = useLibrarySharing(store, c);
  const friendsApi = useFriends(store);
  const { profile, error: profileError } = useProfile(store);
  const own = useOwnCard(store, c, items);
  const accepted = useMemo(() => (friendsApi.friends ?? []).filter((f) => f.status === "accepted"), [friendsApi.friends]);
  const ids = useMemo(() => accepted.map((f) => f.userId), [accepted]);
  const people = usePeople(friendsApi.friends ? reader : null, c, ids);

  const error = friendsApi.error ?? profileError ?? own.error ?? people.error;
  // Each section waits for its own data, so a friend list reload (after Accept) doesn't unmount the search.
  const friendsLoaded = !!people.cards && !!people.items;

  const ownCard = useMemo(() => (own.shared ? buildCard(c, cfg, own.card, own.shared) : null), [c, cfg, own.card, own.shared]);
  const friendCards = useMemo(() => {
    const cards = people.cards;
    const shared = people.items;
    if (!cards || !shared) return [];
    return accepted
      .map((f) => ({ friend: f, built: buildCard(c, cfg, cards.get(f.userId) ?? null, (shared.get(f.userId) ?? []).map((x) => x.item)) }))
      .sort((a, b) => Number(!!b.built.featured) - Number(!!a.built.featured) || (a.friend.displayName || a.friend.handle).localeCompare(b.friend.displayName || b.friend.handle));
  }, [accepted, people.cards, people.items, c, cfg]);

  return (
    <div className="flex flex-col gap-9 pt-6">
      {error && (
        <div role="alert" className={errorBox}>
          {error}
        </div>
      )}
      {!(profile && ownCard) && !error && (
        <div aria-busy="true" className="py-10 text-center font-mono text-xs text-dim motion-safe:animate-pulse">
          Loading people…
        </div>
      )}
      {profile && ownCard && (
        <>
          <section aria-label="How friends see you">
            <h2 className={heading}>How friends see you</h2>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1 basis-[290px] sm:max-w-[420px]">
                <PersonCard cfg={cfg} name={profile.displayName} handle={profile.handle} href={profileHref(profile.handle, c)} card={ownCard} label="You" />
              </div>
              <button type="button" aria-expanded={editing} onClick={() => setEditing((e) => !e)} className={secondaryButton + small}>
                {editing ? "Done" : "Edit card"}
              </button>
            </div>
            {editing && lib.fields && lib.sharing && (
              <div className="mt-3 rounded-xl border border-wd bg-card px-4 py-3.5 sm:max-w-[420px]">
                <CardEditor store={store} c={c} cfg={cfg} items={items} fields={lib.fields} rulesFriends={lib.sharing.rules.friends} onSaved={own.reload} />
              </div>
            )}
            <div className="mt-3">
              <ShareStatus store={store} c={c} lib={lib} />
            </div>
          </section>

          <section aria-label="Friends">
            <h2 className={heading}>Friends</h2>
            {!friendsLoaded ? (
              !error && (
                <div aria-busy="true" className="text-xs text-dim">
                  Loading friends…
                </div>
              )
            ) : friendCards.length === 0 ? (
              <p className="m-0 text-sm text-dim">No friends yet. Find people below.</p>
            ) : (
              <div className={grid}>
                {friendCards.map(({ friend, built }) => (
                  <PersonCard key={friend.userId} cfg={cfg} name={friend.displayName} handle={friend.handle} href={profileHref(friend.handle, c)} card={built} />
                ))}
              </div>
            )}
          </section>

          <FindPeople reader={reader} friendsApi={friendsApi} c={c} selfId={profile.userId} />
        </>
      )}
    </div>
  );
}

function FindPeople({ reader, friendsApi, c, selfId }: { reader: ProfileReader; friendsApi: FriendsApi; c: SharedCollection; selfId: string }) {
  const search = useProfileSearch(reader);
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    search.search(text);
  };
  const results = search.results?.filter((p) => p.userId !== selfId) ?? null;
  const stateOf = (userId: string): Friend | undefined => friendsApi.friends?.find((f) => f.userId === userId);

  return (
    <section aria-label="Find people">
      <h2 className={heading}>Find people</h2>
      <form onSubmit={submit} className="mb-3 flex flex-wrap gap-2">
        <label className="flex min-w-0 flex-1 basis-[200px] flex-col gap-1 text-[11.5px] text-muted">
          Handle or name
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            className="min-w-0 rounded-[9px] border border-wd bg-inset px-3 py-2 text-[13px] text-text outline-none focus:border-accent"
          />
        </label>
        <button type="submit" className={accentButton + " self-end px-4 py-2 text-[13px]"}>
          Search
        </button>
      </form>
      {search.error && (
        <div role="alert" className={errorBox}>
          {search.error}
        </div>
      )}
      {friendsApi.error && (
        <div role="alert" className={errorBox}>
          {friendsApi.error}
        </div>
      )}
      {search.query && !search.error && !results && (
        <div aria-busy="true" className="text-xs text-dim">
          Searching…
        </div>
      )}
      {results && results.length === 0 && <p className="m-0 text-sm text-dim">No public profiles match.</p>}
      {results && results.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {results.map((p) => {
            const entry = stateOf(p.userId);
            return (
              <li key={p.userId} className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-wd bg-card px-4 py-2.5">
                <div className="min-w-0 flex-1 basis-[160px]">
                  <div className="truncate text-sm font-semibold">{p.displayName || "@" + p.handle}</div>
                  {p.displayName && <div className="truncate font-mono text-xs text-dim">@{p.handle}</div>}
                </div>
                <a href={profileHref(p.handle, c)} className="text-xs text-accent hover:underline">
                  View profile
                </a>
                <PersonAction entry={entry} onAdd={() => void friendsApi.request(p.handle)} onAccept={() => void friendsApi.respond(p.userId, true)} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PersonAction({ entry, onAdd, onAccept }: { entry: Friend | undefined; onAdd(): void; onAccept(): void }) {
  if (!entry) {
    return (
      <button type="button" onClick={onAdd} className={accentButton + small}>
        Add friend
      </button>
    );
  }
  if (entry.status === "accepted") return <span className="text-xs text-muted">Friend</span>;
  if (entry.incoming) {
    return (
      <button type="button" onClick={onAccept} className={accentButton + small}>
        Accept
      </button>
    );
  }
  return <span className="text-xs text-muted">Request sent</span>;
}
