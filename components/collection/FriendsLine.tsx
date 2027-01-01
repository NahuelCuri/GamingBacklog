"use client";

// "Ana played this · Pablo is playing this": the friends who have this item too. A name opens
// their card. Nothing when there are none. See docs/FRIENDS_LINE_PLAN.md.
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { Item } from "@/lib/collection/types";
import { play } from "@/lib/motion";
import { friendName, friendScore, friendsWith, friendVerb, type FriendItem } from "@/lib/sharing/friendItems";
import { SHARED_COLLECTIONS } from "@/lib/sharing/store";
import { useCollectionCtx } from "./CollectionContext";
import { FriendItemDialog } from "./FriendItemDialog";

const SHOWN = 2;
const linkButton = "cursor-pointer border-none bg-transparent p-0 text-left text-text2 transition-colors duration-150 [font:inherit] hover:text-accent";

export function FriendsLine({ item }: { item: Item }) {
  const { collection, cfg, friendItems } = useCollectionCtx();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<FriendItem | null>(null);
  const firstHidden = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (all) firstHidden.current?.focus();
  }, [all]);
  // The friends can arrive after the row is open.
  const fadeIn = useCallback((el: HTMLParagraphElement | null) => {
    play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  }, []);

  const c = SHARED_COLLECTIONS.find((x) => x === collection);
  const index = friendItems?.index;
  if (!c || !index) return null;
  const entries = friendsWith(c, cfg, index, item);
  if (entries.length === 0) return null;
  const title = String(item[cfg.modal.titleField] ?? "");
  const shown = all ? entries : entries.slice(0, SHOWN);
  const hidden = entries.length - shown.length;

  return (
    <>
      <p ref={fadeIn} className="mt-3 mb-0 text-[12.5px] text-muted [overflow-wrap:anywhere]">
        {shown.map((e, i) => {
          const score = friendScore(cfg, e.item);
          return (
            <Fragment key={e.friend.userId}>
              {i > 0 && " · "}
              <button
                ref={i === SHOWN ? firstHidden : undefined}
                type="button"
                aria-haspopup="dialog"
                aria-label={`See ${friendName(e.friend)}'s card for ${title}`}
                onClick={() => setOpen(e)}
                className={linkButton + " max-w-full underline underline-offset-2"}
              >
                {friendName(e.friend)}
              </button>{" "}
              {friendVerb(c, e.item[cfg.statusField])}
              {score && (
                <>
                  , <span className="whitespace-nowrap text-text2 tabular-nums">{score}</span>
                </>
              )}
            </Fragment>
          );
        })}
        {hidden > 0 && (
          <>
            {" · "}
            <button type="button" onClick={() => setAll(true)} className={linkButton}>
              +{hidden} more
            </button>
          </>
        )}
      </p>
      {open && <FriendItemDialog c={c} cfg={cfg} entry={open} onClose={() => setOpen(null)} />}
    </>
  );
}
