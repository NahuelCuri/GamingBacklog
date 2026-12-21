"use client";

import { useMemo, useState } from "react";
import { accentButton, secondaryButton } from "@/components/ui/Pills";
import type { CollectionConfig, Item } from "@/lib/collection/types";
import { buildCard, CARD_DEFAULTS, cardStats } from "@/lib/sharing/cards";
import type { ShareableField, SharedCollection, SharingStore } from "@/lib/sharing/store";
import { useMyCard } from "@/lib/sharing/useSharing";

const errorBox = "rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg";
const MAX_STATS = 4;

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));
const sees = (it: Item) => it.visibility === "friends" || it.visibility === "public";

/** "Your card" on the People tab: up to four stats, and the featured item (set from the item's form). */
export function CardEditor({
  store,
  c,
  cfg,
  items,
  fields,
  rulesFriends,
  onSaved,
}: {
  store: SharingStore;
  c: SharedCollection;
  cfg: CollectionConfig;
  items: Item[];
  fields: ShareableField[];
  rulesFriends: string[];
  /** Called after a save returns "ok". */
  onSaved?(): void;
}) {
  const my = useMyCard(store, c);
  const [edited, setEdited] = useState<string[] | null>(null);
  const [cleared, setCleared] = useState(false);
  const [saved, setSaved] = useState(false);
  const [gone, setGone] = useState(false);

  const options = useMemo(() => cardStats(cfg, fields.filter((f) => f.locked || rulesFriends.includes(f.field))), [cfg, fields, rulesFriends]);
  const optionKeys = options.map((o) => o.key);
  const titleOf = (it: Item) => String(it[cfg.modal.titleField] ?? "");

  if (my.error && !my.loaded) return <div className={errorBox}>{my.error}</div>;
  if (!my.loaded) return <div className="text-sm text-dim">Loading your card…</div>;

  const card = my.card;
  // A saved key that isn't offered any more (its field was unshared) drops out without a message.
  const savedKeys = (card?.stats.length ? card.stats : CARD_DEFAULTS[c].stats).filter((k) => optionKeys.includes(k));
  const ticked = edited ?? savedKeys;
  const full = ticked.length >= MAX_STATS;
  const statsDirty = !sameSet(ticked, savedKeys);

  const featuredItem = card?.featuredId != null ? items.find((x) => x.id === card.featuredId) : undefined;
  const shownFeatured = cleared ? undefined : featuredItem;
  const auto = buildCard(c, cfg, null, items.filter(sees)).featured?.item;
  const currentLabel = (cfg.statuses.find((s) => s.value === CARD_DEFAULTS[c].current)?.label ?? CARD_DEFAULTS[c].current).toLowerCase();
  const dirty = statsDirty || cleared;

  const toggle = (key: string) => {
    setSaved(false);
    setEdited(ticked.includes(key) ? ticked.filter((k) => k !== key) : [...ticked, key]);
  };

  const save = async () => {
    // Options' order, not click order.
    const stats = optionKeys.filter((k) => ticked.includes(k));
    const result = await my.save({ featuredId: cleared ? null : (featuredItem?.id ?? null), stats });
    if (result === "ok") {
      setEdited(null);
      setCleared(false);
      setGone(false);
      setSaved(true);
      onSaved?.();
    } else if (result === "not_found") {
      setCleared(false);
      setGone(true);
      setSaved(false);
    }
  };

  return (
    <div>
      <div className="mb-1.5 text-[12.5px] text-muted">Stats on your card</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl border border-wd bg-card px-[14px] py-3 text-[13px] max-[420px]:grid-cols-1">
        {options.map((o) => {
          const on = ticked.includes(o.key);
          return (
            <label key={o.key} className="flex min-w-0 cursor-pointer items-center gap-2 text-text2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
              <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(o.key)} className="size-4 flex-none cursor-pointer accent-(--accent)" />
              <span className="min-w-0 truncate">{o.label}</span>
            </label>
          );
        })}
      </div>
      <div className="mt-2 text-[11.5px] text-dim">{ticked.length === 0 ? "None picked: your card shows the defaults." : "Up to four. Stats only count items friends can see."}</div>

      <div className="mt-3 text-[12.5px] text-muted">Featured item</div>
      {shownFeatured ? (
        <div className="mt-1">
          <div className="flex items-center gap-2.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate">Featured: {titleOf(shownFeatured)}</span>
            <button type="button" onClick={() => { setCleared(true); setSaved(false); }} className={secondaryButton + " px-3 py-1 text-[12.5px]"}>
              Clear
            </button>
          </div>
          {!sees(shownFeatured) && <div className="mt-1 text-[11.5px] text-dim">Only you can see this item, so friends see the automatic pick instead.</div>}
        </div>
      ) : (
        <div className="mt-1 text-[13px]">
          <div className="min-w-0 break-words">{auto ? `Automatic: what you're ${currentLabel} now: ${titleOf(auto)}` : `Automatic: what you're ${currentLabel} now, nothing right now`}</div>
          <div className="mt-1 text-[11.5px] text-dim">To feature an item, open it and choose Feature on my card.</div>
        </div>
      )}
      {gone && <div className="mt-2 text-xs text-neg">That item no longer exists.</div>}
      {my.error && <div className={errorBox + " mt-2"}>{my.error}</div>}

      <div className="mt-2.5 flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={!dirty} className={accentButton + " px-4 py-2 text-[13px] disabled:cursor-not-allowed disabled:opacity-45"}>
          Save card
        </button>
        {saved && !dirty && (
          <span role="status" className="text-xs text-dim">
            Saved.
          </span>
        )}
      </div>
    </div>
  );
}
