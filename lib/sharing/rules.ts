import type { Audience, ShareableField } from "./store";

const AUDIENCES: Audience[] = ["friends", "public"];

/** What a library shares until the user saves any rule: the non-locked fields marked as defaults, per audience. */
export function suggestedRules(fields: ShareableField[]): Record<Audience, string[]> {
  const open = fields.filter((f) => !f.locked);
  return {
    friends: open.filter((f) => f.defaultFriends).map((f) => f.field),
    public: open.filter((f) => f.defaultPublic).map((f) => f.field),
  };
}

/** Whether two rule sets list the same fields for each audience, in any order. */
export function sameRules(a: Record<Audience, string[]>, b: Record<Audience, string[]>): boolean {
  return AUDIENCES.every((au) => a[au].length === b[au].length && a[au].every((f) => b[au].includes(f)));
}
