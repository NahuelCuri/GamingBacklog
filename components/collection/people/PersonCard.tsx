// One person on the People tab: who they are, what they feature and up to four stats.
// The whole card is a link to their profile. See docs/SHARING_PLAN.md, S8.
import type { CollectionConfig } from "@/lib/collection/types";
import type { BuiltCard } from "@/lib/sharing/cards";

interface Props {
  cfg: CollectionConfig;
  /** Display name, or null to show `@handle`. */
  name: string | null;
  handle: string;
  href: string;
  card: BuiltCard;
  /** A small tag beside the name ("You"). */
  label?: string;
}

export function PersonCard({ cfg, name, handle, href, card, label }: Props) {
  const title = name || "@" + handle;
  const featured = card.featured;
  const featuredTitle = featured ? String(featured.item[cfg.modal.titleField] || featured.item.title || "") : "";
  const status = featured?.auto ? (cfg.statuses.find((s) => s.value === featured.item[cfg.statusField])?.label ?? "Now") : "Featured";
  const stats = card.stats.slice(0, 4);

  return (
    <a
      href={href}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-wd bg-card px-4 py-3.5 text-text no-underline transition-colors duration-150 hover:border-accent"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-on-accent"
        >
          {title.replace(/^@/, "").charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[15px] font-semibold">{title}</span>
            {label && <span className="shrink-0 rounded-full border border-wf px-2 py-px text-[10.5px] font-semibold text-muted">{label}</span>}
          </span>
          {name && <span className="block truncate font-mono text-xs text-dim">@{handle}</span>}
        </span>
      </div>
      {!featured && stats.length === 0 && <p className="m-0 text-xs text-dim">Nothing shared yet</p>}
      {featured && (
        <div className="min-w-0">
          <div className="text-[10.5px] font-semibold tracking-[.06em] text-dim uppercase">{status}</div>
          <div className="truncate text-sm text-text2">{featuredTitle}</div>
        </div>
      )}
      {stats.length > 0 && (
        <dl className="m-0 flex min-w-0 flex-wrap gap-x-5 gap-y-2">
          {stats.map((s) => (
            <div key={s.key} className="min-w-0">
              <dd className="m-0 truncate font-mono text-[15px] font-semibold">{s.value}</dd>
              <dt className="truncate text-[11px] text-muted">{s.label}</dt>
            </div>
          ))}
        </dl>
      )}
    </a>
  );
}
