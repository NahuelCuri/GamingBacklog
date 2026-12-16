// The one place that touches localStorage. Storage can throw (private mode, blocked
// site data, quota) and stored values can be stale or malformed, so every read
// returns null for "unset or unusable" and every write may silently do nothing.
// Device-local preferences and caches only: user data belongs in Supabase.

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readString(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Returns false when the value could not be stored. */
export function writeString(key: string, value: string): boolean {
  try {
    const s = storage();
    if (!s) return false;
    s.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {}
}

/** Parsed JSON that passes `valid`, else null. Pass a real check: stored data outlives code changes. */
export function readJSON<T>(key: string, valid: (v: unknown) => v is T): T | null {
  const raw = readString(key);
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return valid(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeJSON(key: string, value: unknown): boolean {
  return writeString(key, JSON.stringify(value));
}
