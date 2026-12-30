// Addresses of sharing pages.
import { withBase } from "@/lib/paths";
import type { SharedCollection } from "./store";

/** Someone's profile, opened on one library. */
export const profileHref = (handle: string, c: SharedCollection) => withBase(`/u/?h=${handle}&t=${c}`);
