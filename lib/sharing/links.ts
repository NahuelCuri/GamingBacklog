// Addresses of sharing pages.
import { withBase } from "@/lib/paths";
import type { SharedCollection } from "./store";

/** Someone's profile, opened on one library. `from` sets where its back link goes. */
export const profileHref = (handle: string, c: SharedCollection, from?: "people") => withBase(`/u/?h=${handle}&t=${c}${from ? `&from=${from}` : ""}`);
