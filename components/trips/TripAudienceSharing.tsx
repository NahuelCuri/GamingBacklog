"use client";

// The owner's half of the share dialog: who sees the trip on their profile (only me / friends /
// public) and what each audience sees of it. See docs/SHARING_PLAN.md, S7c.
import { useState } from "react";
import { VisibilityPicker } from "@/components/collection/sharing/VisibilityPicker";
import { useShell } from "@/components/shell/ShellProvider";
import {
  DATE_MODES,
  SHARING_VISIBILITY_LABELS,
  type Audience,
  type DateMode,
  type ShareableField,
  type SharingStore,
  type TripScope,
  type Visibility,
} from "@/lib/sharing/store";
import { useTripSharing, type TripSharingDraft } from "@/lib/sharing/useSharing";
import { TYPES, type Trip } from "@/lib/trips/model";
import { Button, Chip, Kicker, cx, inputCls } from "./ui";

const AUDIENCES: readonly Audience[] = ["friends", "public"];
const SCOPES: readonly TripScope[] = ["trips", "trip_cards"];

const LABELS: Record<string, string> = {
  subtitle: "Route / subtitle",
  cover: "Cover image",
  status: "Status",
  priority: "Priority",
  tags: "Tags",
  region: "Region / place",
  country: "Country",
  loc: "Location",
  notes: "Notes",
  source: "Source link",
  startTime: "Start time",
  duration: "Time to allow",
  day: "Day",
};

// Display order, as in the plan's field table; fields it doesn't list come last.
const ORDER = ["subtitle", "cover", "status", "priority", "tags", "region", "country", "loc", "notes", "source", "startTime", "duration", "day"];
const rank = (key: string) => {
  const i = ORDER.indexOf(key);
  return i < 0 ? ORDER.length : i;
};

const DATE_LABELS: Record<DateMode, string> = { exact: "Exact dates", month: "Month only", duration: "Number of days", hidden: "Hidden" };

const labelOf = (f: ShareableField) => LABELS[f.key] ?? f.key;
const errorBox = "mb-3 rounded-lg px-3 py-2 text-13 bg-[color-mix(in_srgb,var(--neg)_12%,transparent)] text-neg";

/** Order-insensitive form of a draft, to tell whether two drafts say the same. */
const canon = (d: TripSharingDraft) =>
  JSON.stringify(
    AUDIENCES.map((au) => [
      SCOPES.map((sc) => [...d.rules[au][sc]].sort()),
      d.settings[au].dateMode,
      [...d.settings[au].hiddenCardTypes].sort(),
    ]),
  );

/** What a trip nobody has set up yet starts with: the fields marked as defaults, friends see exact dates, visitors the month. */
function suggestions(fields: Record<TripScope, ShareableField[]>): TripSharingDraft {
  const pick = (scope: TripScope, au: Audience) => fields[scope].filter((f) => !f.locked && (au === "friends" ? f.defaultFriends : f.defaultPublic)).map((f) => f.field);
  return {
    rules: {
      friends: { trips: pick("trips", "friends"), trip_cards: pick("trip_cards", "friends") },
      public: { trips: pick("trips", "public"), trip_cards: pick("trip_cards", "public") },
    },
    settings: {
      friends: { dateMode: "exact", hiddenCardTypes: ["lodging"] },
      public: { dateMode: "month", hiddenCardTypes: ["lodging"] },
    },
  };
}

export function TripAudienceSharing({ store, trip, onVisibility }: { store: SharingStore; trip: Trip; onVisibility(v: Visibility): void }) {
  const { openSettings } = useShell();
  const { fields, sharing, profile, error, save } = useTripSharing(store, trip.id);
  // What was changed, until saved (null shows the saved settings, or the suggestions while nothing is saved).
  const [edited, setEdited] = useState<TripSharingDraft | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const loaded = fields && sharing && profile;
  const unsaved = !!sharing && !sharing.saved;
  const baseline: TripSharingDraft | null = !fields || !sharing ? null : unsaved ? suggestions(fields) : sharing;
  const draft = edited ?? baseline;
  const dirty = !!draft && !!sharing && canon(draft) !== canon(sharing);

  const change = (next: TripSharingDraft) => {
    setJustSaved(false);
    setEdited(next);
  };

  const saveDraft = async () => {
    if (!draft) return false;
    const ok = await save(draft);
    setJustSaved(ok);
    if (ok) setEdited(null);
    return ok;
  };

  // The first share is never empty: save what is shown before anything becomes visible.
  const onPick = async (v: Visibility) => {
    if (v !== "private" && unsaved && !(await saveDraft())) return;
    onVisibility(v);
  };

  const toggleField = (au: Audience, scope: TripScope, field: string) => {
    if (!draft) return;
    const list = draft.rules[au][scope];
    const next = list.includes(field) ? list.filter((f) => f !== field) : [...list, field];
    change({ ...draft, rules: { ...draft.rules, [au]: { ...draft.rules[au], [scope]: next } } });
  };

  const setSettings = (au: Audience, patch: Partial<TripSharingDraft["settings"][Audience]>) => {
    if (!draft) return;
    change({ ...draft, settings: { ...draft.settings, [au]: { ...draft.settings[au], ...patch } } });
  };

  const toggleType = (au: Audience, type: string) => {
    if (!draft) return;
    const list = draft.settings[au].hiddenCardTypes;
    setSettings(au, { hiddenCardTypes: list.includes(type) ? list.filter((t) => t !== type) : [...list, type] });
  };

  const groups: { scope: TripScope; title: string; list: ShareableField[] }[] = SCOPES.map((scope) => ({
    scope,
    title: scope === "trips" ? "Trip" : "Cards",
    list: (fields?.[scope] ?? []).filter((f) => !f.locked).sort((a, b) => rank(a.key) - rank(b.key)),
  }));

  return (
    <section aria-label="Friends and visitors">
      <Kicker as="h3" className="mb-2">Friends and visitors</Kicker>
      {error && (
        <div role="alert" className={errorBox}>
          {error}
        </div>
      )}
      {!loaded || !draft ? (
        !error && <div className="text-13 text-muted">Loading sharing…</div>
      ) : (
        <>
          {!profile.isPublic && (
            <div className="mb-3 flex flex-wrap items-center gap-2.5 rounded-xl border border-wd bg-card px-3 py-2.5 text-xs text-muted">
              <span className="min-w-0 flex-1">Your profile is private: only friends see this trip, even if it’s Public.</span>
              <Button size="sm" onClick={() => openSettings("profile")}>
                Open Settings
              </Button>
            </div>
          )}

          <div className="mb-4">
            <div className="mb-1.5 text-xs font-semibold text-muted">Visible to</div>
            <VisibilityPicker
              value={trip.visibility ?? "private"}
              onChange={(v) => void onPick(v)}
              hint="Shown on your profile. Guests you invited keep full access either way."
            />
          </div>

          <div className="mb-4">
            <div className="mb-1.5 text-xs font-semibold text-muted">What they see</div>
            <div className="mb-2 text-xs text-muted">Always shown: trip name, card title and type.</div>
            <div className="rounded-xl border border-wd bg-card px-3 py-2">
              <div className="grid grid-cols-[1fr_64px_64px] items-center gap-y-1 text-13">
                <span />
                <span className="text-center text-2xs font-semibold text-muted">Friends</span>
                <span className="text-center text-2xs font-semibold text-muted">Public</span>
                {groups.map((g) => (
                  <div key={g.scope} className="contents">
                    <Kicker as="h3" className="col-span-3 mt-1.5">{g.title}</Kicker>
                    {g.list.map((f) => (
                      <div key={f.field} className="contents">
                        <span className="text-text2">{labelOf(f)}</span>
                        {AUDIENCES.map((au) => (
                          <span key={au} className="flex justify-center">
                            <input
                              type="checkbox"
                              aria-label={`${labelOf(f)} (${SHARING_VISIBILITY_LABELS[au]})`}
                              checked={draft.rules[au][g.scope].includes(f.field)}
                              onChange={() => toggleField(au, g.scope, f.field)}
                              className="size-4 cursor-pointer accent-(--accent)"
                            />
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-1.5 text-xs font-semibold text-muted">Dates</div>
            <div className="grid grid-cols-2 gap-2">
              {AUDIENCES.map((au) => (
                <label key={au} className="min-w-0 text-2xs text-muted">
                  {SHARING_VISIBILITY_LABELS[au]}
                  <select
                    aria-label={`Dates (${SHARING_VISIBILITY_LABELS[au]})`}
                    value={draft.settings[au].dateMode}
                    onChange={(e) => {
                      const mode = DATE_MODES.find((m) => m === e.target.value);
                      if (mode) setSettings(au, { dateMode: mode });
                    }}
                    className={cx(inputCls, "mt-1 cursor-pointer")}
                  >
                    {DATE_MODES.map((m) => (
                      <option key={m} value={m}>
                        {DATE_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-1.5 text-xs font-semibold text-muted">Hidden card types</div>
            {AUDIENCES.map((au) => (
              <div key={au} className="mb-2">
                <div className="mb-1 text-2xs text-muted">{SHARING_VISIBILITY_LABELS[au]}</div>
                <div className="flex flex-wrap gap-1.5">
                  {TYPES.map((t) => (
                    <Chip
                      key={t.value}
                      on={draft.settings[au].hiddenCardTypes.includes(t.value)}
                      color={t.color}
                      aria-label={`Hide ${t.label} cards (${SHARING_VISIBILITY_LABELS[au]})`}
                      onClick={() => toggleType(au, t.value)}
                    >
                      {t.label}
                    </Chip>
                  ))}
                </div>
              </div>
            ))}
            <div className="text-xs text-muted">Hidden cards aren’t shown at all.</div>
          </div>

          {unsaved && <div className="mb-2 text-xs text-muted">Suggested. Not saved yet: friends and visitors see only the trip name until you save.</div>}
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={() => void saveDraft()} disabled={!dirty && !unsaved}>
              Save
            </Button>
            {justSaved && !dirty && !unsaved && (
              <span role="status" className="text-xs text-muted">
                Saved.
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
