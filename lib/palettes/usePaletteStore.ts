"use client";

import { useMemo } from "react";
import { useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { supabasePaletteStore, type PaletteStore } from "./store";

/** The signed-in user's palette store, or null while signed out or unconfigured. */
export function usePaletteStore(): PaletteStore | null {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useMemo(() => {
    const sb = getSupabase();
    return sb && uid ? supabasePaletteStore(sb, uid) : null;
  }, [uid]);
}
