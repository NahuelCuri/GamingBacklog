// Which friends have an item too, and what to say about them. Pure: no storage,
// no UI. See docs/FRIENDS_LINE_PLAN.md.
import { titleKey } from "@/lib/collection/draft";
import type { CollectionConfig, Item } from "@/lib/collection/types";
import type { Friend, SharedCollection, SharedItem } from "./store";

export interface FriendItem { friend: Friend; item: Item }
/** Every friend's shared items, by `titleKey`. */
export type FriendIndex = ReadonlyMap<string, FriendItem[]>;

export function buildFriendIndex(cfg: CollectionConfig, friends: Friend[], items: Map<string, SharedItem[]>): FriendIndex {
  const index = new Map<string, FriendItem[]>();
  for (const friend of friends) {
    if (friend.status !== "accepted") continue;
    for (const { item } of items.get(friend.userId) ?? []) {
      const key = titleKey(cfg, item);
      if (!key) continue;
      const list = index.get(key);
      if (list) list.push({ friend, item });
      else index.set(key, [{ friend, item }]);
    }
  }
  return index;
}

export const friendName = (f: Friend) => f.displayName || "@" + f.handle;

/** "9/10", the friend's score. Null when there's none, which includes one they don't share. */
export function friendScore(cfg: CollectionConfig, item: Item): string | null {
  const v = item[cfg.fields.score];
  return typeof v === "number" && Number.isFinite(v) ? `${v}/10` : null;
}

const norm = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Titles already match; this is what else has to. */
function sameWork(c: SharedCollection, mine: Item, theirs: Item): boolean {
  if (c === "movies") return norm(mine.type) === norm(theirs.type);
  if (c === "books") {
    const a = norm(mine.author), b = norm(theirs.author);
    return !a || !b || a === b;
  }
  return true;
}

const DONE = 0, IN_PROGRESS = 1, REST = 2;
interface Wording { verb: string; rank: number }

const BACKLOG: Wording = { verb: "has this in their backlog", rank: REST };
const OTHER: Wording = { verb: "has this", rank: REST };

/** By the friend's status. The verb and the rank come from the same row, so they can't disagree. */
const WORDING: Record<SharedCollection, ReadonlyMap<unknown, Wording>> = {
  games: new Map([
    ["playing", { verb: "is playing this", rank: IN_PROGRESS }],
    ["played", { verb: "played this", rank: DONE }],
    ["backlog", BACKLOG],
  ]),
  books: new Map([
    ["reading", { verb: "is reading this", rank: IN_PROGRESS }],
    ["finished", { verb: "finished this", rank: DONE }],
    ["paused", { verb: "paused this", rank: REST }],
    ["dropped", { verb: "dropped this", rank: REST }],
    ["backlog", BACKLOG],
  ]),
  movies: new Map([
    ["watching", { verb: "is watching this", rank: IN_PROGRESS }],
    ["completed", { verb: "watched this", rank: DONE }],
    ["dropped", { verb: "dropped this", rank: REST }],
    ["backlog", BACKLOG],
  ]),
};

const wording = (c: SharedCollection, status: unknown): Wording => WORDING[c].get(status) ?? OTHER;

export function friendVerb(c: SharedCollection, status: unknown): string {
  return wording(c, status).verb;
}

/** One entry per friend who has `mine` too: done first, then in progress, then the rest; then by name. */
export function friendsWith(c: SharedCollection, cfg: CollectionConfig, index: FriendIndex, mine: Item): FriendItem[] {
  const key = titleKey(cfg, mine);
  if (!key) return [];
  const rank = (e: FriendItem) => wording(c, e.item[cfg.statusField]).rank;
  const best = new Map<string, FriendItem>();
  for (const e of index.get(key) ?? []) {
    if (!sameWork(c, mine, e.item)) continue;
    const have = best.get(e.friend.userId);
    if (!have || rank(e) < rank(have)) best.set(e.friend.userId, e);
  }
  return [...best.values()].sort((a, b) => rank(a) - rank(b) || friendName(a.friend).localeCompare(friendName(b.friend)));
}
