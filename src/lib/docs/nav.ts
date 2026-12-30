import type { docIcons } from "./icons";

export type DocSlug = keyof typeof docIcons;
export interface DocPage { slug: DocSlug; title: string; about: string }

/** The order here is the order in the menu and of the next and previous links. */
export const docGroups: { title: string; pages: DocPage[] }[] = [
  { title: "Start here", pages: [
    { slug: "introduction", title: "What is SolShield?", about: "What you can check, and what SolShield never does." },
    { slug: "quick-start", title: "Your first check", about: "Check a coin, your wallet and a transaction in a few minutes." },
    { slug: "reading-results", title: "What the answers mean", about: "Every color and word that you’ll see in a result." },
  ] },
  { title: "Tools", pages: [
    { slug: "buildcheck", title: "BuildCheck", about: "Find out if a project’s tech works and if a coin is really its own." },
    { slug: "wallet-terminal", title: "Wallet Terminal", about: "Paste a wallet, link or transaction, and follow stolen money." },
    { slug: "wallet-detox", title: "Wallet Detox and reminders", about: "Find old permissions, remove them, and get a reminder." },
    { slug: "browser-guard", title: "Browser Guard", about: "The Chrome extension that checks a request before your wallet opens." },
    { slug: "before-you-sign", title: "Before you sign or send", about: "Check a claim link, an address, a screenshot or a transaction." },
    { slug: "bots", title: "The X and Telegram bots", about: "Check something without leaving the app you’re in." },
  ] },
  { title: "Get help", pages: [
    { slug: "after-a-theft", title: "My wallet was drained", about: "What to do first, in the right order." },
    { slug: "faq", title: "Questions people ask", about: "Short answers about price, safety and mistakes." },
  ] },
  { title: "How it works", pages: [
    { slug: "how-we-check", title: "How we check", about: "Fixed rules decide. The AI explains." },
    { slug: "networks-and-limits", title: "Networks and limits", about: "Where SolShield works, daily limits, and what we can’t see." },
    { slug: "privacy", title: "Your privacy", about: "What leaves your browser and what we keep." },
  ] },
  { title: "For developers", pages: [
    { slug: "mcp", title: "Connect an AI agent", about: "Let your agent check something before it signs." },
    { slug: "open-source", title: "Run it yourself", about: "Get the code and start it on your computer." },
  ] },
  { title: "About", pages: [
    { slug: "shield", title: "$SHIELD", about: "What the tiers give you, and what we don’t promise." },
    { slug: "contact", title: "Contact and brand", about: "Our official places, and how to use the logo." },
  ] },
];

export const docPages = docGroups.flatMap(group => group.pages);
export const docHref = (slug: string) => slug === "introduction" ? "/docs" : "/docs/" + slug;
export const findDoc = (slug: string) => docPages.find(page => page.slug === slug);
