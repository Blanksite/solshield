import type { PlainPart } from "./plain-answer";
import type { BuildCheckerId, BuildCheckerState } from "./types";

/** The words and parts of the picture that shows how a check runs. */
export type CheckerStates = Partial<Record<BuildCheckerId, BuildCheckerState>>;
export type AnswerId = "tech" | "token" | "coin";

export const SWARM_INPUTS = [
  { id: "address", label: "Coin address" },
  { id: "website", label: "Website" },
  { id: "github", label: "GitHub" },
  { id: "x", label: "X post" },
] as const;

export const SWARM_CHECKERS: Array<{ id: BuildCheckerId; name: string; job: string; more: string; answers: AnswerId }> = [
  { id: "browser", name: "Browser", job: "Uses the website", more: "Opens the project in a real browser, presses its buttons and watches what happens.", answers: "tech" },
  { id: "code", name: "Code reader", job: "Reads the public code", more: "Looks for original code, recent updates and real downloads.", answers: "tech" },
  { id: "xpost", name: "X reader", job: "Reads the post", more: "Reads the post you shared and the claims inside it.", answers: "token" },
  { id: "link", name: "Coin matcher", job: "Is it the real coin?", more: "Looks for this exact coin address on the project’s own website and on CoinGecko.", answers: "token" },
  { id: "site", name: "Site checker", job: "Who runs the website", more: "Checks the web address, its age and known lookalikes.", answers: "token" },
  { id: "coin", name: "Coin rules", job: "Who can make more", more: "Checks if someone can create new coins, freeze yours or stop you from selling.", answers: "coin" },
  { id: "wallets", name: "Wallet tracker", job: "Who holds the coins", more: "Follows the biggest holders, early buyers and linked wallets.", answers: "coin" },
];

export const SWARM_ANSWERS: Array<{ id: AnswerId; more: string }> = [
  { id: "tech", more: "We open the project in a real browser, press its buttons and read its public code." },
  { id: "token", more: "Anyone can attach a famous project to a new coin. We look for the coin’s address in the project’s own pages." },
  { id: "coin", more: "We check who can still create coins, freeze yours or sell enough to crash the price." },
];

export const SWARM_IDLE = "Paste a coin. I’ll check it.";
export const SWARM_READY = "Got it. Press Run BuildCheck.";
export const SWARM_WORKING = "On it. Watch the lines.";
export const SWARM_POKES = ["Hey! I’m ready when you are.", "I don’t trust promises. I test them.", "You don’t need to connect a wallet."];
export const SWARM_DONE: Record<PlainPart["tone"], string> = {
  good: "I found nothing bad. The reasons are below.",
  warn: "I have some doubts. The reasons are below.",
  bad: "Careful with this one. The reasons are below.",
  none: "I could not check enough to say.",
};

/** The scan's own steps, in the words of the guard. */
export const SWARM_STEPS: Array<[RegExp, string]> = [
  [/^Target resolved/, "Got it. Let me look."],
  [/^Querying initial/, "Reading the coin and its code."],
  [/^Inspecting the project site/, "Opening the website."],
  [/^Opening a (?:public|linked)/, "Trying the website."],
  [/^Looking for the coin/, "Looking for the coin on its own website."],
  [/^Cross-referencing/, "Checking who runs it."],
  [/^Scoring/, "Putting it all together."],
];
export const stepLine = (title?: string | null) => SWARM_STEPS.find(([rule]) => rule.test(title ?? ""))?.[1] ?? SWARM_WORKING;

/** What the person typed, so the matching input lights up. */
export function inputKind(value: string): (typeof SWARM_INPUTS)[number]["id"] | null {
  const text = value.trim();
  if (!text) return null;
  if (/^(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\//i.test(text) || /^@\w+$/.test(text)) return "x";
  if (/^(?:https?:\/\/)?(?:www\.)?github\.com\//i.test(text)) return "github";
  if (/^0x[a-f0-9]{40}$/i.test(text) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return "address";
  return /^(?:https?:\/\/)?[^\s/]+\.[a-z]{2,}/i.test(text) ? "website" : "address";
}
