// Shared with the legacy app: same key and values ('dark' | 'light'), so the
// user's choice carries over and both apps can read/write it safely.
export const THEME_KEY = "backlog:theme";

export type ThemeMode = "dark" | "light";

export function readTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

const listeners = new Set<() => void>();

export function applyTheme(mode: ThemeMode) {
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {}
  listeners.forEach((cb) => cb());
}

/** Calls `cb` when the theme changes here (applyTheme) or in another tab (storage event). */
export function subscribeTheme(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== THEME_KEY) return;
    document.documentElement.dataset.theme = readTheme();
    cb();
  };
  listeners.add(cb);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

// Runs in <head> before first paint so there is no dark→light flash.
export const themeInitScript = `try{if(localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)})==='light')document.documentElement.dataset.theme='light'}catch(e){}`;
