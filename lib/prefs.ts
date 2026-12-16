// Per-user library visibility (Settings). Uses the legacy keys and value shape
// as-is, so the old and new app stay in sync while both are live:
//   backlog:libs:<uid>      visible library keys
//   backlog:libsSeen:<uid>  every library that existed when last saved
import { LIBRARY_KEYS, type LibraryKey } from "@/config/libraries";
import { readJSON, writeJSON } from "@/lib/storage";

export const libsKey = (uid: string | null) => "backlog:libs:" + (uid || "anon");
export const seenKey = (uid: string | null) => "backlog:libsSeen:" + (uid || "anon");

const isArray = (v: unknown): v is unknown[] => Array.isArray(v);

/**
 * Trips used to be members-only, yet "seen" listed it for everyone, so a saved
 * list without it doesn't mean the user hid it. This marker in "seen" says
 * trips was really on offer; until it's there, trips counts as new.
 */
const TRIPS_OPEN = "trips:open";

function markSeen(uid: string | null) {
  writeJSON(seenKey(uid), [...LIBRARY_KEYS, TRIPS_OPEN]);
}

/**
 * Visible libraries, in picker order. Libraries added since the user last
 * saved default to visible; ones they hid stay hidden.
 */
export function loadVisibleLibs(uid: string | null): LibraryKey[] {
  const saved = readJSON(libsKey(uid), isArray);
  if (saved && saved.length) {
    const seen = readJSON(seenKey(uid), isArray) ?? [];
    const wasSeen = (k: LibraryKey) => seen.includes(k) && (k !== "trips" || seen.includes(TRIPS_OPEN));
    const next = LIBRARY_KEYS.filter((k) => saved.includes(k) || !wasSeen(k));
    markSeen(uid);
    return next;
  }
  markSeen(uid);
  return [...LIBRARY_KEYS];
}

export function saveVisibleLibs(uid: string | null, libs: LibraryKey[]) {
  writeJSON(libsKey(uid), libs);
}

/** Toggle one library; returns null when it would hide the last visible one. */
export function toggleLib(current: LibraryKey[], key: LibraryKey): LibraryKey[] | null {
  if (current.includes(key)) return current.length <= 1 ? null : current.filter((k) => k !== key);
  return LIBRARY_KEYS.filter((k) => current.includes(k) || k === key);
}
