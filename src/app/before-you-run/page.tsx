import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import RunChecker from "./RunChecker";
import s from "./before-you-run.module.css";

export const metadata: Metadata = {
  title: "Before You Run It | SolShield",
  description: "Someone gave you a command to paste? Show it to Siaga first. See what it would do to your computer and your wallet, in plain words. It is read, never run.",
  alternates: { canonical: "/before-you-run" },
};

const pixel = localFont({ src: "../terminal/fonts/GeistPixel-Square.woff2", variable: "--pixel", display: "swap" });
const sans = localFont({ src: "../terminal/fonts/Geist-Variable.woff2", variable: "--sans", weight: "100 900", display: "swap" });
const mono = localFont({ src: "../terminal/fonts/GeistMono-Variable.woff2", variable: "--mono", weight: "100 900", display: "swap" });

export default function BeforeYouRunPage() {
  return <main className={`${s.page} ${pixel.variable} ${sans.variable} ${mono.variable}`}>
    <nav className={s.top} aria-label="SolShield navigation">
      <Link className={s.brand} href="/" prefetch={false}><img src="/logo.png" width="34" height="34" alt="" />SolShield</Link>
      <span className={s.built}><span className={s.mark} aria-hidden="true" />Built in Venice</span>
      <ThemeToggleButton />
    </nav>
    <RunChecker />
  </main>;
}
