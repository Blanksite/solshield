import type { Metadata } from "next";
import CommandStudio from "@/components/landing/CommandStudio";

export const metadata: Metadata = {
  title: "SolShield Command Studio",
  robots: { index: false },
};

export default function StudioPage() {
  return <CommandStudio />;
}
