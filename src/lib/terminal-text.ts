/** Small helpers for every kind of result in the terminal. Safe to use in the browser and on the server. */

export type VerdictLevel = "danger" | "look" | "clear" | "unfinished" | "unused" | "info";
export type Line = [text: string, ...values: (string | number)[]];
export interface Verdict { level: VerdictLevel; title: Line; points: Line[] }

export const one = (count: number, single: string, many: string): Line => count === 1 ? [single] : [many, count];

const HAS_LINK = /\.[a-z]{2,}|:\/\/|www|t\.me/i;

/** Token and app names come from the blockchain, where anyone can write anything. */
export function label(value: unknown, max = 28): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[^\p{L}\p{N} $+_()./'’&-]/gu, "").replace(/\s+/g, " ").trim();
  return !clean || clean.length > max || HAS_LINK.test(clean) || /^0x[0-9a-f]{6,}/i.test(clean) ? null : clean;
}

/** The title of a page, short enough for one line and without anything to click or copy. */
export function siteName(title: string): string | null {
  const clean = title.replace(/\S*(?::\/\/|www\.|t\.me)\S*/gi, " ").replace(/[^\p{L}\p{N} $+_()./'’&·|,:!?–—-]/gu, "").replace(/\s+/g, " ").trim();
  return clean.length > 80 ? clean.slice(0, 79).trimEnd() + "…" : clean || null;
}

/** Words from a web page, without anything that points to a person or a wallet. */
export function siteCopy(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return hideAddresses(value.slice(0, max * 4).replace(/[\p{C}\s]+/gu, " ")).replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]").trim().slice(0, max);
}

export const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.min(100_000, Math.max(0, Math.trunc(value))) : 0;

/** Removes addresses and transaction IDs before a question leaves for the AI. */
export function hideAddresses(text: string): string {
  return text.replace(/0x[0-9a-fA-F]{8,}/g, "[address]").replace(/(?<![0-9a-zA-Z])[1-9A-HJ-NP-Za-km-z]{32,90}(?![0-9a-zA-Z])/g, "[address]");
}
