"use client";

import { useMemo } from "react";
import { useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { supabaseProfileReader, supabaseSharingStore, type ProfileReader, type SharingStore } from "./store";

/** The signed-in user's sharing store, or null while signed out or unconfigured. */
export function useSharingStore(): SharingStore | null {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useMemo(() => {
    const sb = getSupabase();
    return sb && uid ? supabaseSharingStore(sb, uid) : null;
  }, [uid]);
}

/** Reads other people's profiles and shared items; works signed out. Null only when Supabase is unconfigured. */
export function useProfileReader(): ProfileReader | null {
  return useMemo(() => {
    const sb = getSupabase();
    return sb ? supabaseProfileReader(sb) : null;
  }, []);
}
