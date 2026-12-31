"use client";

// The signed-in user's palettes for the whole app (lib/palettes/sync.ts).
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_PALETTE } from "@/config/palettes";
import { useAuth } from "@/lib/auth";
import type { PaletteChoices } from "./store";
import { lastPaletteUser, paletteSync, type PaletteState } from "./sync";
import { usePaletteStore } from "./usePaletteStore";

interface Palettes extends PaletteState {
  choose: (changes: Partial<PaletteChoices>) => void;
}

const DEFAULTS: PaletteState = { choices: DEFAULT_PALETTE, error: false };
const serverState = () => DEFAULTS;

// Without a provider (tests of single components) everything shows the defaults.
const PaletteContext = createContext<Palettes>({ ...DEFAULTS, choose: () => {} });

export function PaletteProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const uid = user?.id ?? (status === "loading" ? lastPaletteUser() : null);
  const store = usePaletteStore();
  const sync = useMemo(() => paletteSync(uid, store), [uid, store]);
  useEffect(() => sync.start(), [sync]);
  const state = useSyncExternalStore(sync.subscribe, sync.get, serverState);
  const value = useMemo(() => ({ ...state, choose: sync.choose }), [state, sync]);
  return <PaletteContext.Provider value={value}>{children}</PaletteContext.Provider>;
}

export const usePalettes = (): Palettes => useContext(PaletteContext);
