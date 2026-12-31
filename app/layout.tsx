import type { Metadata, Viewport } from "next";
// Self-hosted from npm: next/font/google fetches from Google at build time, which broke
// the build when Google changed its font file URLs.
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/jetbrains-mono";
import { paletteCss } from "@/config/palettes";
import { themeInitScript } from "@/lib/theme";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Backlog",
  description: "Games, books, movies, expenses and trips.",
};

// viewport-fit=cover makes env(safe-area-inset-*) non-zero on notched phones,
// which the floating controls rely on.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <style dangerouslySetInnerHTML={{ __html: paletteCss() }} />
      </head>
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
