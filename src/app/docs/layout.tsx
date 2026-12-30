import localFont from "next/font/local";
import type { ReactNode } from "react";
import DocsShell from "@/components/docs/DocsShell";
import s from "@/components/docs/docs.module.css";

const pixel = localFont({ src: "../terminal/fonts/GeistPixel-Square.woff2", variable: "--pixel", display: "swap" });
const sans = localFont({ src: "../terminal/fonts/Geist-Variable.woff2", variable: "--sans", weight: "100 900", display: "swap" });
const mono = localFont({ src: "../terminal/fonts/GeistMono-Variable.woff2", variable: "--mono", weight: "100 900", display: "swap", preload: false });

export default function DocsLayout({ children }: { children: ReactNode }) {
  return <div className={`${s.docs} ${pixel.variable} ${sans.variable} ${mono.variable}`}><DocsShell>{children}</DocsShell></div>;
}
