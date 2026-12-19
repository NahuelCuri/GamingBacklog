// Site base path on GitHub Pages (https://nahuelcuri.github.io/GamingBacklog/).
// next/link and next/router add it automatically; plain URLs (fetch, <a>) need it.
export const BASE_PATH = "/GamingBacklog";

export const withBase = (path: string) => BASE_PATH + (path.startsWith("/") ? path : "/" + path);

export const SETTINGS_PATH = "/settings/";

/** usePathname() may or may not end in "/" (trailingSlash); compare paths with the slash on. */
export const withSlash = (p: string) => (p.endsWith("/") ? p : p + "/");
