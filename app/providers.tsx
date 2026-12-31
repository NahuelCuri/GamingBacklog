"use client";

import type { ReactNode } from "react";
import { ShellProvider } from "@/components/shell/ShellProvider";
import { AuthProvider } from "@/lib/auth";
import { PaletteProvider } from "@/lib/palettes/usePalettes";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <PaletteProvider>
        <ShellProvider>{children}</ShellProvider>
      </PaletteProvider>
    </AuthProvider>
  );
}
