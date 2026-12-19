"use client";

import { useCallback, useEffect, useState } from "react";
import { Eyebrow } from "@/components/ui/Modal";
import { fetchAdminUsage, usageView, type AdminUsage } from "@/lib/admin";
import { errorMessage } from "@/lib/supabase";

export function AdminUsagePanel({ uid }: { uid: string }) {
  const [usage, setUsage] = useState<AdminUsage | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  // Fetches and settles into a result; state is set only in the `.then`, never in an effect body.
  const fetchUsage = useCallback(
    () =>
      fetchAdminUsage().then(
        (data) => {
          if (data) setUsage(data);
          setError("");
          setBusy(false);
        },
        (e: unknown) => {
          setError(errorMessage(e, "Could not load usage."));
          setBusy(false);
        },
      ),
    [],
  );
  const refresh = () => {
    setBusy(true);
    setError("");
    void fetchUsage();
  };

  useEffect(() => {
    void fetchUsage();
  }, [fetchUsage]);

  const v = usage ? usageView(usage, uid) : null;

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={refresh}
          title="Refresh"
          className="cursor-pointer rounded-md border border-wh px-[9px] py-1 font-mono text-[11px] text-muted transition-[color,border-color] duration-200 hover:border-wk hover:text-text"
        >
          ↻ Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-[9px] border border-neg/25 bg-neg/8 px-3 py-2.5 text-xs text-neg">
          {error}
        </div>
      )}

      {v && (
        <>
          <div className="rounded-xl border border-we bg-card px-4 py-[15px]">
            <div className="mb-[9px] flex items-baseline justify-between">
              <span className="text-xs text-muted">Total database size</span>
              <span className="font-mono text-[13px] font-bold" style={{ color: v.pctColor }}>
                {v.total} <span className="font-normal text-dim">/ {v.limit}</span>
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-[5px] bg-inset">
              <div className="h-full rounded-[5px] transition-[width] duration-400" style={{ width: v.pct, background: v.pctColor }} />
            </div>
            <div className="mt-1.5 font-mono text-[10.5px] text-dim">{v.pct} of quota used</div>
          </div>

          <Eyebrow className="mt-[18px]">By user</Eyebrow>
          <div className="flex flex-col gap-2.5">
            {v.users.map((u) => (
              <div key={u.key}>
                <div className="mb-[5px] flex items-baseline justify-between gap-2.5">
                  <span className="truncate font-mono text-[11.5px]" style={{ color: u.isMe ? "var(--accent)" : "var(--text)" }}>
                    {u.email}
                  </span>
                  <span className="shrink-0 font-mono text-[11.5px] font-bold text-text">{u.size}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-inset">
                  <div className="h-full rounded bg-accent opacity-70 transition-[width] duration-400" style={{ width: u.barW }} />
                </div>
              </div>
            ))}
          </div>
          {!v.users.length && <div className="text-xs text-dim">No per-user rows returned.</div>}
        </>
      )}

      {busy && <div className="font-mono text-xs text-dim">Loading usage…</div>}
    </div>
  );
}
