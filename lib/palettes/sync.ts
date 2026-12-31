// One user's palette choices, kept on this device (so a page opens in the right
// colours) and in the account. See docs/PALETTES_PLAN.md, C4.
import { LIBRARY_KEYS } from "@/config/libraries";
import { DEFAULT_PALETTE } from "@/config/palettes";
import { readJSON, readString, removeKey, writeJSON, writeString } from "@/lib/storage";
import { toChoices, type PaletteChoices, type PaletteStore } from "./store";

export const palettesKey = (uid: string) => "backlog:palettes:" + uid;

const LAST_USER = "backlog:palettesLast";

/**
 * Who was signed in on this device last (null after signing out). A page opens before
 * the session is confirmed: until then it uses their colours, not a flash of the defaults.
 */
export const lastPaletteUser = (): string | null => readString(LAST_USER);

export interface PaletteState {
  choices: PaletteChoices;
  /** The last save failed, and what it held was undone. */
  error: boolean;
}

export interface PaletteSync {
  /** The same object until something changes. */
  get: () => PaletteState;
  subscribe: (cb: () => void) => () => void;
  /** Loads the account's choices and follows other tabs. Returns the stop function. */
  start: () => () => void;
  choose: (changes: Partial<PaletteChoices>) => void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readCopy(key: string): PaletteChoices | null {
  const copy = readJSON(key, isRecord);
  return copy ? toChoices(Object.entries(copy)) : null;
}

/** `uid` null (signed out): nothing is stored. `store` null: choices go no further than this device. */
export function paletteSync(uid: string | null, store: PaletteStore | null): PaletteSync {
  const key = uid === null ? null : palettesKey(uid);
  /** What the account is believed to hold. */
  let saved: PaletteChoices = (key ? readCopy(key) : null) ?? { ...DEFAULT_PALETTE };
  /** Picked here, not saved yet. */
  let pending: Partial<PaletteChoices> = {};
  let error = false;
  let state: PaletteState = { choices: saved, error };
  let loading: Promise<void> | null = null;
  let saving = false;
  const listeners = new Set<() => void>();

  /** `write`: false for what another tab wrote, which is on the device already. */
  function publish(write = true) {
    const choices = { ...saved, ...pending };
    const moved = LIBRARY_KEYS.some((k) => choices[k] !== state.choices[k]);
    if (!moved && error === state.error) return;
    state = { choices: moved ? choices : state.choices, error };
    if (moved && write && key) writeJSON(key, choices);
    listeners.forEach((cb) => cb());
  }

  /** Saves what is pending, one request at a time so quick picks can't arrive out of order. */
  async function flush(to: PaletteStore) {
    if (saving) return;
    saving = true;
    while (loading) await loading;
    while (Object.keys(pending).length) {
      const batch = { ...pending };
      try {
        await to.save(batch);
        saved = { ...saved, ...batch };
        for (const k of LIBRARY_KEYS) if (pending[k] === batch[k]) delete pending[k];
        publish();
      } catch {
        pending = {};
        error = true;
        publish();
        // Half of a save may have gone through: ask what the account holds now.
        try {
          saved = await to.load();
          publish();
        } catch {}
      }
    }
    saving = false;
  }

  return {
    get: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    start() {
      let stopped = false;
      if (uid === null) removeKey(LAST_USER);
      else writeString(LAST_USER, uid);
      const onStorage = (e: StorageEvent) => {
        if (!key || e.key !== key) return;
        const copy = readCopy(key);
        if (!copy) return;
        saved = copy;
        publish(false);
      };
      if (key) window.addEventListener("storage", onStorage);
      if (store) {
        const load: Promise<void> = store
          .load()
          .then(
            (choices) => {
              if (stopped) return;
              saved = choices;
              publish();
            },
            // The device copy (or the defaults) will do until the next visit.
            () => {},
          )
          .then(() => {
            if (loading === load) loading = null;
          });
        loading = load;
      }
      return () => {
        stopped = true;
        window.removeEventListener("storage", onStorage);
      };
    },
    choose(changes) {
      error = false;
      if (!store) {
        saved = { ...saved, ...changes };
        publish();
        return;
      }
      pending = { ...pending, ...changes };
      publish();
      void flush(store);
    },
  };
}
