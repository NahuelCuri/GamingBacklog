// What a People card shows: the featured item and up to four stats, decided from the
// items the viewer can see. Pure: no storage, no UI. See docs/SHARING_PLAN.md, S8.
import { metric } from "@/lib/collection/stats";
import type { CollectionConfig, Item, MetricSpec } from "@/lib/collection/types";
import type { ProfileCard, SharedCollection, ShareableField } from "./store";

export const CARD_DEFAULTS: Record<SharedCollection, { current: string; stats: string[] }> = {
  games: { current: "playing", stats: ["statusCount:played", "statusCount:playing", "avg:score"] },
  books: { current: "reading", stats: ["statusCount:finished", "statusCount:reading", "avg:score"] },
  movies: { current: "watching", stats: ["statusCount:completed", "statusCount:watching", "avg:rating"] },
};

/** A stable key for a summary spec: `"count:"`, `"statusCount:played"`, `"sum:hltb"`. */
export function statKey(spec: MetricSpec): string {
  return `${spec.kind}:${"status" in spec ? spec.status : "field" in spec ? (spec.field ?? "") : ""}`;
}

/** The item keys a spec reads. */
export function specFields(cfg: CollectionConfig, spec: MetricSpec): string[] {
  const out: string[] = [];
  if (spec.kind === "statusCount" || spec.kind === "completion") out.push(cfg.statusField);
  if ("field" in spec && spec.field) out.push(spec.field);
  if ("over" in spec) out.push(spec.over);
  if ("per" in spec && spec.per) out.push(spec.per);
  if ("vs" in spec) out.push(spec.vs);
  if ("perDays" in spec && spec.perDays) out.push(spec.perDays.from, spec.perDays.to);
  if ("match" in spec && spec.match && typeof spec.match === "object") out.push(spec.match.field);
  return out;
}

const MONEY_KINDS: readonly string[] = ["moneySum", "net", "savingsRate", "avgPerDay", "maxAmount", "accountSum"];

const isMoney = (spec: MetricSpec): boolean => MONEY_KINDS.includes(spec.kind) || (spec.kind === "perUnit" && !!spec.money);

/** Summary specs a card may show with these shareable fields, in config order. */
function eligible(cfg: CollectionConfig, fields: ShareableField[]): MetricSpec[] {
  const allowed = new Set([cfg.statusField, ...fields.map((f) => f.key)]);
  return cfg.stats.summary.filter((spec) => !isMoney(spec) && specFields(cfg, spec).every((k) => allowed.has(k)));
}

/** The stats a person can pick for their card. */
export function cardStats(cfg: CollectionConfig, fields: ShareableField[]): { key: string; label: string }[] {
  return eligible(cfg, fields).map((spec) => ({ key: statKey(spec), label: spec.label }));
}

export interface BuiltCard {
  featured: { item: Item; auto: boolean } | null;
  stats: { key: string; label: string; value: string }[];
}

const hasValue = (v: unknown): boolean => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);

export function buildCard(c: SharedCollection, cfg: CollectionConfig, card: ProfileCard | null, items: Item[]): BuiltCard {
  const chosen = card?.featuredId != null ? items.find((x) => x.id === card.featuredId) : undefined;
  let featured: BuiltCard["featured"] = chosen ? { item: chosen, auto: false } : null;
  if (!featured) {
    const current = items
      .filter((x) => x[cfg.statusField] === CARD_DEFAULTS[c].current)
      .sort((a, b) => String(a[cfg.modal.titleField] ?? "").localeCompare(String(b[cfg.modal.titleField] ?? "")));
    if (current.length) featured = { item: current[0], auto: true };
  }

  const keys = card?.stats.length ? card.stats : CARD_DEFAULTS[c].stats;
  const stats: BuiltCard["stats"] = [];
  for (const key of keys) {
    const spec = cfg.stats.summary.find((s) => statKey(s) === key);
    if (!spec || isMoney(spec)) continue;
    // A friend who doesn't share hours mustn't show "0 hours".
    if (!specFields(cfg, spec).every((f) => items.some((x) => hasValue(x[f])))) continue;
    stats.push({ key, label: spec.label, value: metric(cfg, items, spec).value });
  }
  return { featured, stats };
}
