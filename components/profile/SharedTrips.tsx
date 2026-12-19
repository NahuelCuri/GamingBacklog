"use client";

// Someone's shared trips, read-only: one open at a time, its cards grouped by day (or by type).
// No map and no link into the Trip Planner; a shared location is a plain OpenStreetMap link.
import Image from "next/image";
import { useState } from "react";
import { sourceShort } from "@/components/trips/cardBits";
import { sharedTripDates } from "@/lib/sharing/tripDates";
import type { SharedTrip } from "@/lib/sharing/store";
import { PRIOS, STATUSES, TYPES, type TripCard } from "@/lib/trips/model";

const muted = "text-[12px] text-muted";

/** Cards in the order they were planned. */
const planned = (cards: TripCard[]) => [...cards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title));

interface Group {
  key: string;
  heading: string;
  cards: TripCard[];
}

/** By day when any shown card has one ("Day 1", …, then "Not scheduled"), else by type. */
export function groupCards(cards: TripCard[]): Group[] {
  const sorted = planned(cards);
  if (sorted.some((c) => typeof c.day === "number")) {
    const days = [...new Set(sorted.flatMap((c) => (typeof c.day === "number" ? [c.day] : [])))].sort((a, b) => a - b);
    const out: Group[] = days.map((d) => ({ key: "d" + d, heading: "Day " + d, cards: sorted.filter((c) => c.day === d) }));
    const rest = sorted.filter((c) => typeof c.day !== "number");
    if (rest.length) out.push({ key: "none", heading: "Not scheduled", cards: rest });
    return out;
  }
  const known: Group[] = TYPES.map((t) => ({ key: t.value, heading: t.label, cards: sorted.filter((c) => c.type === t.value) }));
  const other = sorted.filter((c) => !TYPES.some((t) => t.value === c.type));
  if (other.length) known.push({ key: "other", heading: "Other", cards: other });
  return known.filter((g) => g.cards.length > 0);
}

export function SharedTrips({ trips }: { trips: SharedTrip[] }) {
  const [open, setOpen] = useState<string | null>(trips[0]?.trip.id ?? null);
  return (
    <div className="flex flex-col gap-3">
      {trips.map(({ trip, cards, dateMode }) => {
        const expanded = open === trip.id;
        const dates = sharedTripDates(trip, dateMode);
        return (
          <section key={trip.id} className="overflow-hidden rounded-xl border border-wd bg-card">
            {expanded && trip.cover && (
              <div className="relative aspect-[16/5] w-full">
                <Image src={trip.cover} alt="" fill sizes="1100px" unoptimized loading="lazy" referrerPolicy="no-referrer" className="object-cover" />
              </div>
            )}
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={"trip-" + trip.id}
              onClick={() => setOpen(expanded ? null : trip.id)}
              className="flex w-full cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 bg-transparent px-4 py-3.5 text-left text-inherit hover:bg-wa"
            >
              <span className="text-[15px] font-bold tracking-[-.01em]">{trip.name}</span>
              {trip.subtitle && <span className="text-[12.5px] text-muted">{trip.subtitle}</span>}
              <span className="flex-1" />
              {dates && <span className="font-mono text-[12px] text-text2">{dates}</span>}
              <span className="font-mono text-[12px] text-dim">
                {cards.length} {cards.length === 1 ? "card" : "cards"}
              </span>
            </button>
            {expanded && (
              <div id={"trip-" + trip.id} className="flex flex-col gap-4 border-t border-wc px-4 pt-3 pb-4">
                {cards.length === 0 && <div className={muted}>No cards shared.</div>}
                {groupCards(cards).map((g) => (
                  <div key={g.key}>
                    <div className="mb-1.5 text-[11px] font-semibold tracking-[.08em] text-dim uppercase">{g.heading}</div>
                    {g.cards.map((c) => (
                      <CardRow key={c.id} card={c} />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

const isHttp = (s: string) => /^https?:\/\//i.test(s);

function CardRow({ card }: { card: TripCard }) {
  const type = TYPES.find((t) => t.value === card.type);
  const status = STATUSES.find((s) => s.value === card.status);
  const prio = PRIOS.find((p) => p.value === card.priority);
  const loc = card.loc && typeof card.loc.lat === "number" && typeof card.loc.lng === "number" ? card.loc : null;
  const place = [card.region, typeof card.country === "string" ? card.country.toUpperCase() : ""].filter(Boolean).join(", ");
  const tags = Array.isArray(card.tags) ? card.tags : [];
  const source = typeof card.source === "string" && card.source ? card.source : "";
  return (
    <div className="border-b border-wc py-2 last:border-b-0">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="flex items-center gap-1.5 text-[11.5px] text-muted">
          <span aria-hidden className="size-[7px] flex-none rounded-full" style={{ background: type?.color ?? "var(--color-dim)" }} />
          {type?.label ?? card.type}
        </span>
        <span className="text-[13.5px] font-medium">{card.title}</span>
        {status && (
          <span className="text-[12px]" style={{ color: status.text }}>
            {status.label}
          </span>
        )}
        {prio && <span className={muted}>{prio.label}</span>}
        {place && <span className={muted}>{place}</span>}
        {card.startTime && <span className="font-mono text-[12px] text-muted">{card.startTime}</span>}
        {card.duration && <span className="font-mono text-[12px] text-muted">{card.duration}</span>}
        {tags.map((t) => (
          <span key={t} className="rounded-[5px] bg-chip px-[7px] py-[2px] text-[11px] whitespace-nowrap text-muted2">
            {t}
          </span>
        ))}
        {source &&
          (isHttp(source) ? (
            <a href={source} target="_blank" rel="noopener noreferrer" className="max-w-[240px] truncate text-[12px] text-accent hover:underline">
              {sourceShort(source)}
            </a>
          ) : (
            <span className={muted}>{source}</span>
          ))}
        {loc && (
          <a
            href={`https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=15/${loc.lat}/${loc.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[12px] text-accent hover:underline"
          >
            Map
          </a>
        )}
      </div>
      {card.notes && <div className="mt-1 text-[12.5px] leading-[1.55] text-text3">{card.notes}</div>}
    </div>
  );
}
