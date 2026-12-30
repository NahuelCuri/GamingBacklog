"use client";

// A friend's version of one item, for a quick look over your own library: only what they share.
import { CloseIcon } from "@/components/icons";
import { CellView, colEmpty, sharedDetails, SharedItemDetail } from "@/components/profile/SharedItem";
import { Modal } from "@/components/ui/Modal";
import { closeButton } from "@/components/ui/Pills";
import { cellValue, reviewOf } from "@/lib/collection";
import type { CollectionConfig } from "@/lib/collection/types";
import { friendName, type FriendItem } from "@/lib/sharing/friendItems";
import { profileHref } from "@/lib/sharing/links";
import type { SharedCollection } from "@/lib/sharing/store";

export function FriendItemDialog({ c, cfg, entry, onClose }: { c: SharedCollection; cfg: CollectionConfig; entry: FriendItem; onClose(): void }) {
  const { friend, item } = entry;
  const name = friendName(friend);
  const title = String(item[cfg.modal.titleField] ?? "");
  const columns = cfg.table.columns.filter((col) => !col.primary && !colEmpty(col, item));
  // A field already shown as a column isn't repeated among the details.
  const skip = columns.map((col) => col.key);
  const more = !!reviewOf(cfg, item) || sharedDetails(cfg, item, skip).length > 0;

  return (
    <Modal onClose={onClose} label={`${name}'s card for ${title}`} width={560}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <h2 className="m-0 text-lg font-semibold tracking-[-.01em]">{title}</h2>
          <div className="mt-1 text-[12.5px] text-muted">
            {name}
            {name !== "@" + friend.handle && <span className="ml-2 font-mono text-xs text-dim">@{friend.handle}</span>}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className={closeButton + " flex-none"}>
          <CloseIcon size={13} />
        </button>
      </div>
      {columns.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-[13px]">
          {columns.map((col) => (
            <div key={col.key} className="min-w-0">
              <div className="mb-1 text-[11px] tracking-[.06em] text-dim uppercase">{col.label}</div>
              <CellView cell={cellValue(cfg, col, item)} col={{ ...col, right: false }} wrap />
            </div>
          ))}
        </div>
      )}
      {more && (
        // Always stacked: the dialog is too narrow for the review beside the details.
        <div className="-mx-[14px] mt-1">
          <SharedItemDetail cfg={cfg} item={item} isMobile skip={skip} />
        </div>
      )}
      {!more && columns.length === 0 && <p className="mt-5 mb-0 text-sm text-dim">{name} only shares the title.</p>}
      <div className="mt-5 flex justify-end">
        <a href={profileHref(friend.handle, c)} className="text-xs text-accent hover:underline">
          See their library
        </a>
      </div>
    </Modal>
  );
}
