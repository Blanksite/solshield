"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight, ArrowUp, Check, ChevronDown, Coins, Copy, ImageUp, KeyRound, Link2, Route, Wallet, X } from "lucide-react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import { useToolText } from "@/components/ToolText";
import ShieldGuard, { type GuardMood } from "@/components/buildcheck/ShieldGuard";
import type { Loss } from "@/lib/recent-losses";
import { guessAbout, hear, newCase, type AskFor } from "@/lib/terminal-agent";
import { caseStepsFor } from "@/lib/terminal-case";
import type { TerminalTurn } from "@/lib/terminal-answer";
import { causeSteps, NO_ANSWERS, nextQuestion, QUESTIONS, type CauseEvidence, type CauseFacts, type CauseQuestion } from "@/lib/terminal-cause";
import type { ImageFacts } from "@/lib/terminal-image";
import { gap, stepLine, trailReport, type TrailFacts, type TrailProof, type TrailStep } from "@/lib/terminal-trail";
import type { TxFacts } from "@/lib/terminal-transaction";
import {
  emptyWalletFacts, isSolanaPrivateKey, readTerminalInput, verdictFor,
  type LinkFacts, type Line, type NetworkToCheck, type TerminalFacts, type VerdictLevel, type WalletFacts,
} from "@/lib/wallet-terminal";
import { Busy, loadAddress, post, trailEvents, type Step } from "./checks";
import { hasSecret, lossLine, runPerisai, type Desk } from "./perisai";
import { readouts, SHOWN_AS_NUMBER } from "./readouts";
import ScanFigure, { type Signal } from "./ScanFigure";
import ShareResult from "./ShareResult";
import { shrinkImage } from "./shrink-image";
import s from "./terminal.module.css";

interface Go { label: Line; href: string }
type Entry = { id: number } & (
  | { type: "you"; text: string; picture?: string }
  | { type: "say"; lines: Line[]; tone?: "warn" | "alarm"; go?: Go }
  | { type: "check"; steps: Step[]; done?: boolean }
  | { type: "result"; facts: TerminalFacts; go: Go[]; example?: boolean; tokenAddress?: string; follow?: string; cause?: string; proofs?: TrailProof[]; trail?: TrailFacts }
  /** Perisai at work: who is talking, each check, and what it needs from the person. */
  | { type: "agent"; mood: GuardMood; status: Line }
  | { type: "job"; label: Line; state: Step["state"]; finding?: Line }
  | { type: "note"; text: string }
  | { type: "need"; what: AskFor; text: string; answer?: string | null }
  | { type: "pick"; losses: Loss[]; answer?: Loss | null }
  | { type: "ask"; question: CauseQuestion; answer: string[] | null }
  | { type: "trail"; steps: TrailStep[]; proofs: TrailProof[]; running: boolean }
  /** `ai` marks what Venice wrote. The fixed answers are ours. */
  | { type: "answer"; text: string | null; ai?: boolean }
);

const EXAMPLE: WalletFacts = {
  ...emptyWalletFacts("evm"), attachedChecked: true, transactions: 214, checked: ["Ethereum", "Base"], permissions: 3, unlimited: 2,
  top: [
    { token: "USDT", spender: "Example Swap", network: "Ethereum", major: true, unlimited: true, exploited: false, personal: false },
    { token: "USDC", spender: null, network: "Base", major: true, unlimited: true, exploited: false, personal: false },
    { token: "WETH", spender: "Example Market", network: "Ethereum", major: true, unlimited: false, exploited: false, personal: false },
  ],
};
/** The whole screen takes the colour of the result. A result without a clear direction stays blue. */
const SIGNAL: Record<VerdictLevel, Signal> = { danger: "danger", look: "look", clear: "clear", unfinished: "ready", unused: "ready", info: "ready" };
const KINDS = [
  { name: "Wallet", hint: "Paste a wallet address", Icon: Wallet }, { name: "Token", hint: "Paste a token address", Icon: Coins },
  { name: "Link", hint: "Paste a link", Icon: Link2 }, { name: "Transaction", hint: "Paste a transaction ID", Icon: ArrowLeftRight },
] as const;
/** Fixed answers to the common questions. They are instant, always the same and cost nothing. */
const READY: Record<string, string> = {
  "What is a permission?": "When you use a crypto app, you often allow it to take a token from your wallet. That’s a permission. The app keeps it after you leave the site, and even after you disconnect your wallet. If that app gets hacked, the thief can use your permission. That’s why it helps to remove the ones you don’t use.",
  "How do scammers empty wallets?": "Most of them do one of three things. They get you to approve a permission on a fake site. They get you to type your recovery phrase. Or they get you to sign something you didn’t read. Never share your recovery phrase, and stop when your wallet asks for something you didn’t expect.",
  "What does “no limit” mean?": "The app can take all of that token from your wallet, not only the amount you traded. That also counts for tokens you receive later. It stays that way until you remove the permission.",
  "How do I remove a permission?": "Open Wallet Detox and connect the wallet that gave the permission. Pick the permission and confirm in your wallet. You pay a small network fee. Disconnecting your wallet from a site doesn’t remove it.",
  "How do I stay safe?": "Keep your recovery phrase offline and never type it on a website. Read what your wallet shows before you confirm. Open sites from the project’s official profile, not from messages. Check your permissions now and then and remove the ones you don’t use.",
  "I already opened it. What now?": "Only opening a page usually doesn’t move any money. If you connected your wallet or confirmed something, paste your wallet address here so I can check it. If you typed your recovery phrase, move everything to a new wallet with a new phrase now.",
  "Can I get it back?": "Sometimes. A crypto payment can’t be undone, but when the money sits at an exchange, that exchange can freeze it while the police look into it. Speed matters most, so report it today. Anyone who asks for a fee to get your money back is almost always another scammer.",
  "How do I find the transaction?": "Open your wallet and look at the activity or history. Tap the payment you didn’t make. Choose to view it on an explorer such as Solscan or Etherscan, and copy that link. Paste it here and I’ll follow the money.",
  "How do I report it?": "Copy the report and send it to two places. First the exchange, through the support page on its official website: say that stolen money arrived there. Then the police where you live, and give the exchange your case number. Never share your recovery phrase, not even with support.",
};
const START = ["What is a permission?", "How do scammers empty wallets?"];
/** For someone who comes from “Where did my money go?”. */
const START_MONEY = ["How do I find the transaction?", "How do scammers empty wallets?"];
const AFTER_RISK = ["What should I do first?", "What does “no limit” mean?", "How do I remove a permission?"];
const AFTER_TOKENS = ["Should I worry about these tokens?", "How do I stay safe?"];
const AFTER_CLEAR = ["What did you check?", "How do I stay safe?"];
const AFTER_LINK = ["What should I do now?", "I already opened it. What now?"];
const AFTER_COIN = ["Is this token a scam?", "What should I check before I buy?"];
const AFTER_TX = ["What does this mean for me?", "What should I do now?"];
const AFTER_TRAIL = ["Can I get it back?", "How do I report it?"];
const AFTER_SITE = ["Is this a scam?", "Can I connect my wallet here?"];

/** The first taps with Perisai. These start a case instead of a fixed answer. */
const STORIES = ["My money is gone", "Is this a scam?"];
const START_AGENT = [...STORIES, "What is a permission?"];
const NEEDS: Record<AskFor, { line: string; hint: string }> = {
  wallet: { line: "Paste your wallet address. It’s public, so that’s fine to share.", hint: "Paste it here" },
  link: { line: "Paste the link here. We open it for you, so you don’t have to.", hint: "Paste a link" },
};
const MOODS: Record<VerdictLevel, GuardMood> = { danger: "bad", look: "warn", clear: "good", unfinished: "none", unused: "none", info: "none" };

const PICTURES = "image/png,image/jpeg,image/webp";

export default function TerminalChat({ networks, top, intro }: { networks: NetworkToCheck[]; top: ReactNode; intro: ReactNode }) {
  const t = useToolText();
  const { lang } = useSiteLanguage();
  const say = ([text, ...values]: Line) => text === "{0}" ? String(values[0]) : t(text, ...values);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string>("Paste or ask");
  const [money, setMoney] = useState(false);
  const [handed, setHanded] = useState("");
  const facts = useRef<TerminalFacts | null>(null);
  const history = useRef<TerminalTurn[]>([]);
  const running = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const readerScrolled = useRef(false);
  /** Takes the answer to the question that is on the screen. */
  const reply = useRef<((values: string[]) => void) | null>(null);
  /** Perisai is still in its trial, so for now it only answers at /terminal#perisai. */
  const [agent, setAgent] = useState(false);
  const heard = useRef<((text: string | null) => void) | null>(null);
  const chosen = useRef<((loss: Loss | null) => void) | null>(null);

  useEffect(() => () => running.current?.abort(), []);
  // Bring each new message to the top once, then leave the scroll position to the reader.
  const turns = entries.reduce<Entry[][]>((list, entry) => {
    if (entry.type === "you") list.push([entry]); else list.at(-1)?.push(entry);
    return list;
  }, []);
  useEffect(() => {
    const box = log.current, turn = box?.lastElementChild as HTMLElement | null;
    if (!box || !turn || !turns.length) return;
    readerScrolled.current = false;
    box.scrollTo({ top: turn.offsetTop - 10, behavior: scrolling() });
  }, [turns.length]);
  // Keep the newest step or question in view, then show the result.
  const growing = entries.reduce((sum, entry) => entry.type === "trail" && entry.running ? sum + entry.steps.length + 1 : sum, 0);
  const asked = entries.filter(entry => entry.type === "ask" || entry.type === "pick").length;
  const needing = entries.find(entry => entry.type === "need" && entry.answer === undefined) as Extract<Entry, { type: "need" }> | undefined;
  const waiting = !!needing || entries.some(entry => (entry.type === "ask" && !entry.answer) || (entry.type === "pick" && entry.answer === undefined));
  const ended = entries.filter(entry => entry.type === "result" && ["trail", "cause", "case"].includes(entry.facts.kind)).length;
  // Perisai adds one line at a time. Follow it, unless the reader went somewhere else.
  const told = entries.reduce((sum, entry) => sum + (entry.type === "job" ? entry.state === "run" ? 1 : 2 : entry.type === "need" || entry.type === "note" ? 1 : 0), 0);
  useEffect(() => {
    const box = log.current, lines = box?.querySelectorAll("[data-told]"), line = lines?.[lines.length - 1];
    if (!box || !line || readerScrolled.current) return;
    const move = line.getBoundingClientRect().bottom + 44 - box.getBoundingClientRect().bottom;
    if (move > 0) box.scrollTo({ top: box.scrollTop + move, behavior: scrolling() });
  }, [told]);
  useEffect(() => {
    const box = log.current, found = box?.querySelectorAll(growing ? "ol[data-running]" : waiting ? "[data-ask]" : "[data-ended]"), item = found?.[found.length - 1];
    // Before the first step, the new message itself is still on its way to the top.
    if (!box || !item || growing === 1 || readerScrolled.current) return;
    const view = box.getBoundingClientRect(), { top, bottom } = item.getBoundingClientRect();
    const move = growing ? bottom + 30 - view.bottom : waiting ? Math.min(bottom + 40 - view.bottom, top - 14 - view.top) : top + Math.min(300, view.height - 110) - view.bottom;
    if (move > 0) box.scrollTo({ top: box.scrollTop + move, behavior: scrolling() });
  }, [growing, asked, waiting, ended]);

  type NewEntry = Entry extends infer E ? E extends Entry ? Omit<E, "id"> : never : never;
  function add(entry: NewEntry): number {
    const id = nextId.current++;
    setEntries(list => [...list, { ...entry, id } as Entry]);
    return id;
  }
  const update = (id: number, change: (entry: Entry) => Entry) => setEntries(list => list.map(entry => entry.id === id ? change(entry) : entry));
  const step = (id: number, next: Step) => update(id, entry => entry.type !== "check" ? entry : {
    ...entry, steps: entry.steps.some(item => item.id === next.id) ? entry.steps.map(item => item.id === next.id ? next : item) : [...entry.steps, next],
  });

  async function ask(question: string, signal: AbortSignal, explain = false) {
    const id = add({ type: "answer", text: null, ai: true });
    const shown = explain ? t("Explain this result.") : question;
    try {
      const { answer, offTopic } = await post<{ answer: string | null; offTopic?: boolean }>("/api/terminal",
        { question: shown, explain, facts: facts.current, history: history.current, lang }, signal, 30);
      if (offTopic) return update(id, () => ({ id, type: "say", lines: [["I can only help with wallet safety: permissions, tokens, links and scams."]] }));
      if (!answer) throw new Error("No answer");
      history.current = [...history.current, { question: shown, answer }].slice(-3);
      update(id, entry => ({ ...entry, text: answer }) as Entry);
    } catch (error) {
      if (signal.aborted) return;
      const line: Line = error instanceof Busy && error.limit === "yours" ? ["You’ve used today’s questions. Checking wallets and links still works."]
        : error instanceof Busy && error.limit === "everyone" ? ["The AI has answered its maximum for today. Checking wallets and links still works."]
        : error instanceof Busy ? ["That’s a lot of questions at once. Wait a few minutes, then ask again."]
        : ["The AI can’t answer right now. Please try again in a minute."];
      // The rule-based result above already stands on its own, so a missing explanation needs no apology.
      setEntries(list => explain && !(error instanceof Busy) ? list.filter(entry => entry.id !== id)
        : list.map(entry => entry.id === id ? { id, type: "say", lines: [line], tone: "warn" } : entry));
    }
  }

  function showResult(found: TerminalFacts, go: Go[], extra: { example?: boolean; tokenAddress?: string; follow?: string; cause?: string; proofs?: TrailProof[]; trail?: TrailFacts } = {}) {
    facts.current = found;
    history.current = [];
    add({ type: "result", facts: found, go, ...extra });
  }

  function walletLinks(found: WalletFacts, address: string): Go[] {
    const network = found.family === "solana" ? "solana" : networks.find(item => item.name === found.top[0]?.network)?.key;
    return [
      ...(found.attachedUnknown.length ? [{ label: ["See what to do now"], href: "/wallet-incident" } as Go] : []),
      ...(found.permissions ? [{ label: ["Remove permissions"], href: "/wallet-detox?" + new URLSearchParams({ address, ...(network ? { network } : {}) }) } as Go] : []),
      ...(found.contract ? [{ label: ["Open the token check"], href: "/token-audit" } as Go] : []),
    ];
  }

  /** Shows every step of a check. */
  function checkAddress(address: string, signal: AbortSignal) {
    let id = 0;
    return loadAddress(address, networks, signal, {
      set: next => { id ||= add({ type: "check", steps: [] }); step(id, next); },
      clear: () => { const old = id; id = 0; setEntries(list => list.filter(entry => entry.id !== old)); },
    });
  }

  async function checkTransaction(id: string, signal: AbortSignal): Promise<void> {
    const label: Line = ["Transaction"];
    const entry = add({ type: "check", steps: [{ id: "tx", label, state: "run" }] });
    const result = await post<{ facts: TxFacts | null; network?: string }>("/api/terminal/transaction", { id }, signal, 55).catch(() => null);
    if (signal.aborted) return;
    step(entry, { id: "tx", label, state: result?.facts ? "ok" : "fail", note: result?.facts ? ["{0}", result.facts.network] : result ? ["not found"] : ["not available"] });
    if (!result?.facts) {
      add({ type: "say", tone: "warn", lines: [result ? ["We couldn’t find this transaction on the networks we check. If it’s new, try again in a minute."] : ["Something went wrong. Please try again."]] });
      return;
    }
    const { facts: found, network = "" } = result;
    showResult(found, [
      ...(found.given.length ? [{ label: ["Remove permissions"], href: "/wallet-detox" } as Go] : []),
      { label: ["See the full record"], href: "/wallet-incident?" + new URLSearchParams({ tx: id, network }) },
    ], found.status === "success" && (found.taken.length || found.sent.length || found.other.length) ? { follow: id, cause: id } : {});
  }

  /** Shows every step as soon as it is found. */
  async function followTrail(id: string, signal: AbortSignal): Promise<void> {
    const steps: TrailStep[] = [], proofs: TrailProof[] = [];
    const entry = add({ type: "trail", steps, proofs, running: true });
    const show = (running: boolean) => update(entry, () => ({ id: entry, type: "trail", steps: [...steps], proofs: [...proofs], running }));
    const stopWith = (line: Line) => { if (steps.length) show(false); else setEntries(list => list.filter(item => item.id !== entry)); add({ type: "say", tone: "warn", lines: [line] }); };
    let found: TrailFacts | null = null;
    for await (const event of trailEvents(id, signal)) {
      if (event.type === "step") { steps.push(event.step); proofs.push(event.proof); show(true); }
      else if (event.type === "end") found = { kind: "trail", steps, end: event.end };
      else if (event.type === "none") return stopWith(event.reason === "missing" ? ["We couldn’t find this transaction on the networks we check. If it’s new, try again in a minute."] : ["No wallet lost money in this transaction, so there’s nothing to follow."]);
      else return stopWith(["Something went wrong. Please try again."]);
    }
    if (signal.aborted) return;
    if (!found) return stopWith(["Something went wrong. Please try again."]);
    show(false);
    showResult(found, [], { proofs });
    await ask("", signal, true);
  }

  /** Waits until the person picks an answer. */
  function askPerson(question: CauseQuestion, signal: AbortSignal): Promise<string[]> {
    const id = add({ type: "ask", question, answer: null });
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => { reply.current = null; reject(new Error("Stopped")); }, { once: true });
      reply.current = values => { reply.current = null; update(id, entry => ({ ...entry, answer: values }) as Entry); resolve(values); };
    });
  }

  /** First what the blockchain shows, then what only the owner knows. */
  async function findCause(id: string, signal: AbortSignal): Promise<void> {
    const signer: Line = ["Who signed it"], more: Line = ["What else left this wallet"], place: Line = ["Where it went"];
    const entry = add({ type: "check", steps: [{ id: "signer", label: signer, state: "run" }, { id: "more", label: more, state: "run" }, { id: "place", label: place, state: "run" }] });
    const result = await post<{ evidence: CauseEvidence | null; reason: "nothing" | "missing" | null }>("/api/terminal/cause", { id }, signal, 70).catch(error => { if (error instanceof Busy) { setEntries(list => list.filter(item => item.id !== entry)); throw error; } return null; });
    if (signal.aborted) return;
    if (result?.reason === "nothing") {
      setEntries(list => list.filter(item => item.id !== entry));
      return void add({ type: "say", tone: "warn", lines: [["No wallet lost money in this transaction. Paste the one where your money left."]] });
    }
    const seen: CauseEvidence = result?.evidence ?? { network: "", way: "unread", lookalike: false, coins: 0, times: 0, networks: 0, minutes: null, permissionDays: null, history: false, others: null };
    const other = seen.way === "permission" || seen.way === "message", unread = seen.way === "unread";
    update(entry, item => item.type !== "check" ? item : { ...item, done: !unread, steps: [
      { id: "signer", label: signer, state: unread ? "fail" : other || seen.way === "attached" ? "warn" : "ok", note: unread ? ["not available"] : other ? ["another wallet"] : seen.way === "attached" ? ["unknown contract"] : ["your wallet"] },
      { id: "more", label: more, state: !seen.history ? "fail" : seen.times > 1 ? "warn" : "ok", note: !seen.history ? ["not available"] : seen.times > 1 ? ["found: {0}", seen.times - 1] : ["nothing"] },
      { id: "place", label: place, state: unread ? "fail" : seen.lookalike ? "warn" : "ok", note: unread ? ["not available"] : seen.lookalike ? ["a lookalike address"] : ["no lookalike"] },
      ...(seen.others !== null ? [{ id: "others", label: ["Other wallets it emptied"], state: seen.others ? "warn" : "ok", note: seen.others ? ["at least {0}", seen.others] : ["none found"] } satisfies Step] : []),
    ] });
    let found: CauseFacts = { kind: "cause", ...seen, ...NO_ANSWERS };
    for (let question = nextQuestion(found); question; question = nextQuestion(found)) {
      const values = await askPerson(question, signal);
      found = { ...found, [question]: QUESTIONS[question].many ? values : values[0] } as CauseFacts;
    }
    const { level } = verdictFor(found);
    showResult(found, level === "danger" ? [{ label: ["Free help from SEAL 911"], href: "https://securityalliance.org/seal-911" }] : other || seen.way === "signed" ? [{ label: ["Remove permissions"], href: "/wallet-detox" }] : [], unread ? {} : { follow: id });
  }

  const offTopic: Line = ["I can only help with wallet safety: permissions, tokens, links and scams."];
  const alarm = () => add({ type: "say", tone: "alarm", lines: [
    ["Stop. That looks like a recovery phrase or private key."],
    ["We didn’t send it anywhere. Never paste it on a website or give it to anyone. We only need your public address."],
  ] });

  /** Perisai picks the checks, runs them and asks for what is missing. */
  async function tellPerisai(story: string, signal: AbortSignal): Promise<void> {
    const face = add({ type: "agent", mood: "work", status: ["Reading what you wrote"] });
    let checks = 0;
    const look = (mood: GuardMood, status: Line) => update(face, entry => ({ ...entry, mood, status }) as Entry);
    const wait = <T,>(entry: NewEntry, slot: { current: ((value: T) => void) | null }) => new Promise<T>((resolve, reject) => {
      look("idle", ["Waiting for you"]);
      const id = add(entry);
      signal.addEventListener("abort", () => { slot.current = null; reject(new Error("Stopped")); }, { once: true });
      slot.current = value => { slot.current = null; update(id, old => ({ ...old, answer: value }) as Entry); look("work", ["Thinking about the next step"]); resolve(value); };
    });
    const desk: Desk = {
      signal, lang, networks,
      job: label => {
        look("work", ["Check {0}", ++checks]);
        const id = add({ type: "job", label, state: "run" });
        return (state, finding) => { update(id, entry => ({ ...entry, state, finding }) as Entry); look("work", ["Thinking about the next step"]); };
      },
      say: text => void add({ type: "note", text }),
      need: (what, text) => { setTimeout(() => input.current?.focus({ preventScroll: true })); return wait<string | null>({ type: "need", what, text }, heard); },
      pick: losses => wait<Loss | null>({ type: "pick", losses }, chosen),
      question: async question => { look("idle", ["Waiting for you"]); const values = await askPerson(question, signal); look("work", ["Thinking about the next step"]); return values; },
    };
    const outcome = await runPerisai(story, desk);
    if (signal.aborted) return;
    if (outcome.type === "secret") { look("bad", ["Stopped"]); return void alarm(); }
    if (outcome.type !== "case") {
      setEntries(list => list.filter(entry => entry.id !== face));
      return outcome.type === "question" ? ask(story, signal) : void add({ type: "say", lines: [offTopic] });
    }
    const { facts: found, trail, wallet } = outcome, { level } = verdictFor(found), cause = found.parts.find(part => part.kind === "cause");
    look(MOODS[level], checks === 1 ? ["Done, 1 check"] : ["Done, {0} checks", checks]);
    const links = wallet ? walletLinks(wallet.facts, wallet.address) : [];
    showResult(found, [
      ...links, ...(!links.length && cause && ["permission", "message", "signed"].includes(cause.way) ? [{ label: ["Remove permissions"], href: "/wallet-detox" } as Go] : []),
      ...(level === "danger" && (found.about === "lost" || found.about === "phrase") ? [{ label: ["Free help from SEAL 911"], href: "https://securityalliance.org/seal-911" } as Go] : []),
    ], trail ? { proofs: trail.proofs, trail: trail.facts } : {});
    await ask("", signal, true);
  }

  /** What the person types while Perisai waits for it. Null: they don't have it. */
  async function answerNeed(text: string | null) {
    const give = heard.current;
    if (!give || (text !== null && !text.trim())) return;
    setDraft("");
    // Never repeat a recovery phrase on screen. Perisai stops when it sees one.
    if (text !== null && await hasSecret(text)) {
      give(text);
      return setEntries(list => list.map(entry => entry.type === "need" && entry.answer === text ? { ...entry, answer: "••••••••••••" } : entry));
    }
    give(text === null ? null : text.trim().slice(0, 2000));
  }

  function start(text: string, task: (signal: AbortSignal) => Promise<void>) {
    if (running.current) return;
    const controller = new AbortController(), { signal } = controller;
    running.current = controller;
    setBusy(true);
    add({ type: "you", text: t(text) });
    void task(signal).catch(error => {
      if (signal.aborted) return;
      setEntries(list => list.flatMap(item => item.type !== "trail" || !item.running ? [item] : item.steps.length ? [{ ...item, running: false }] : []));
      add({ type: "say", tone: "warn", lines: [error instanceof Busy && error.limit ? ["That’s the maximum number of money trails for today. You can still check wallets, links and transactions."] : error instanceof Busy ? ["That’s a lot of questions at once. Wait a few minutes, then ask again."] : ["Something went wrong. Please try again."]] });
    }).finally(() => {
      if (running.current === controller) running.current = null;
      if (!signal.aborted) setBusy(false);
    });
  }

  const follow = (id: string) => start("Follow the money", signal => followTrail(id, signal));
  const explain = (id: string) => start("How did they get in?", signal => findCause(id, signal));

  async function checkPicture(file: File) {
    if (running.current) return;
    const controller = new AbortController(), { signal } = controller;
    running.current = controller;
    setBusy(true);
    const picture = URL.createObjectURL(file);
    const mine = add({ type: "you", text: t("My screenshot"), picture });
    const label: Line = ["Reading your picture"];
    const id = add({ type: "check", steps: [{ id: "picture", label, state: "run" }] });
    try {
      const image = await shrinkImage(file).catch(() => null);
      if (!image) {
        step(id, { id: "picture", label, state: "fail", note: ["not available"] });
        add({ type: "say", tone: "warn", lines: [["We can’t open that file. Send a PNG, JPG or WebP picture."]] });
        return;
      }
      const { facts: found } = await post<{ facts: ImageFacts }>("/api/terminal/image", { image, lang }, signal, 60);
      if (signal.aborted) return;
      step(id, { id: "picture", label, state: found.risk === "unread" ? "fail" : "ok", note: found.risk === "unread" ? ["not available"] : undefined });
      // Don't leave a recovery phrase on the screen.
      if (found.secret) update(mine, entry => ({ ...entry, picture: undefined }) as Entry);
      showResult(found, []);
      if (!found.secret && found.risk !== "unread") await ask("", signal, true);
    } catch (error) {
      if (signal.aborted) return;
      step(id, { id: "picture", label, state: "fail", note: ["not available"] });
      add({ type: "say", tone: "warn", lines: [error instanceof Busy && error.limit ? ["That’s the maximum number of pictures for today. You can still paste text and links."]
        : error instanceof Busy ? ["That’s a lot of questions at once. Wait a few minutes, then ask again."] : ["Something went wrong. Please try again."]] });
    } finally {
      if (running.current === controller) running.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  async function checkLink(url: string, signal: AbortSignal): Promise<LinkFacts | null> {
    const address: Line = ["Web address"], lists: Line = ["Lists of reported scams"], page: Line = ["What the page says"], age: Line = ["Age of the address"];
    const id = add({ type: "check", steps: [{ id: "link", label: address, state: "run" }, { id: "lists", label: lists, state: "run" }, { id: "page", label: page, state: "run" }, { id: "age", label: age, state: "run" }] });
    const found = (await post<{ facts: LinkFacts }>("/api/terminal/link", { url }, signal, 45).catch(() => null))?.facts ?? null;
    if (signal.aborted) return null;
    const stopped = found !== null && !found.movedTo && (found.status === "TYPOSQUAT_CRITICAL" || found.reported === true), known = found?.status === "VERIFIED" && !found.movedTo;
    const steps: Step[] = [
      { id: "link", label: address, state: !found ? "fail" : found.status === "SUSPICIOUS" || found.status === "TYPOSQUAT_CRITICAL" || found.usesName ? "warn" : "ok", note: found ? ["{0}", found.host] : ["not available"] },
      ...(known ? [] : [{ id: "lists", label: lists, state: found?.reported == null ? "fail" : found.reported ? "warn" : "ok", note: found?.reported == null ? ["not available"] : found.reported ? ["reported"] : ["not listed"] }] satisfies Step[]),
      // A copy is never opened, and a project we know doesn't need to be read.
      ...(stopped || known ? [] : [
        { id: "page", label: page, state: !found || found.read === "none" ? "fail" : found.asks.length ? "warn" : "ok", note: !found || found.read === "none" ? ["not available"] : found.read === "some" ? ["not complete"] : undefined },
        // The age of a free page builder says nothing about the page on it.
        ...(found?.sharedHost ? [] : [{ id: "age", label: age, state: found?.ageDays == null ? "fail" : found.ageDays < 30 ? "warn" : "ok", note: found?.ageDays == null ? ["not available"] : ["days old: {0}", found.ageDays] }] satisfies Step[]),
      ] satisfies Step[]),
    ];
    update(id, entry => entry.type !== "check" ? entry : { ...entry, steps, done: found !== null });
    return found;
  }

  async function run(raw: string, story = false) {
    let read = readTerminalInput(raw);
    if (read.kind === "empty" || running.current) return;
    // On Solana a private key looks just like a transaction ID. Find out here, before anything is shown or sent.
    if (read.kind === "transaction" && !read.id.startsWith("0x") && await isSolanaPrivateKey(read.id).catch(() => true)) read = { kind: "secret" };
    if (agent && read.kind !== "secret" && await hasSecret(raw)) read = { kind: "secret" };
    // A story goes to Perisai. A bare address, link or short question keeps its quick answer.
    const words = ("question" in read ? read.question : raw).split(/\s+/).filter(Boolean).length, heardCase = hear(newCase(), raw);
    const tell = agent && read.kind !== "secret" && read.kind !== "typo" && (story || (words > 3 && (!facts.current || heardCase.items.length > 0 || ["lost", "phrase"].includes(guessAbout(heardCase)))));
    // Never repeat a recovery phrase on screen, not even the one that was just pasted.
    add({ type: "you", text: read.kind === "secret" ? "••••••••••••" : raw.trim().slice(0, 500) });
    setDraft("");
    if (read.kind === "secret") {
      alarm();
      return;
    }
    if (read.kind === "name" && !tell) {
      add({ type: "say", lines: [["We can’t look up names yet. Copy the full address from your wallet and paste it here."]] });
      return;
    }
    if (read.kind === "typo") {
      add({ type: "say", tone: "warn", lines: [["That address has a wrong or missing character. Copy it from your wallet again."]] });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setBusy(true);
    try {
      if (tell) return await tellPerisai(raw.trim(), signal);
      if (read.kind === "question") return await ask(read.question, signal);
      facts.current = null;
      if (read.kind === "transaction") {
        await checkTransaction(read.id, signal);
        if (signal.aborted || !facts.current) return;
      } else if (read.kind === "link") {
        const found = await checkLink(read.url, signal);
        if (signal.aborted) return;
        if (!found) {
          add({ type: "say", tone: "warn", lines: [["We couldn’t check that link. Don’t open it until you know who sent it."]] });
          return;
        }
        showResult(found, []);
      } else if (read.kind !== "name") {
        const found = await checkAddress(read.address, signal);
        if (signal.aborted) return;
        setEntries(list => list.map(entry => entry.type === "check" ? { ...entry, done: true } : entry));
        if (found.kind === "token") showResult(found, [], { tokenAddress: read.address }); else showResult(found, walletLinks(found, read.address));
      }
      // "is 0x… ok?" is the same as pasting the address. Longer questions get their own answer.
      const own = ("question" in read ? read.question : "").split(/\s+/).filter(Boolean).length > 3;
      const current = facts.current as TerminalFacts | null, level = current && verdictFor(current).level;
      // A calm wallet speaks for itself. A web page always deserves a sentence about what it is.
      if (own || level === "danger" || level === "look" || (current?.kind === "link" && current.page)) await ask("question" in read ? read.question : "", signal, !own);
    } catch {
      if (!signal.aborted) add({ type: "say", tone: "warn", lines: [["Something went wrong. Please try again."]] });
    } finally {
      if (running.current === controller) running.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  /** A tapped question. Uses the fixed answer when there is one. */
  function tap(hint: string) {
    if (agent && STORIES.includes(hint)) return void run(t(hint), true);
    if (!Object.hasOwn(READY, hint)) return void run(t(hint));
    const question = t(hint), answer = t(READY[hint]);
    add({ type: "you", text: question });
    add({ type: "answer", text: answer });
    history.current = [...history.current, { question, answer }].slice(-3);
  }

  function example() {
    add({ type: "you", text: t("Show me an example") });
    showResult(EXAMPLE, [], { example: true });
  }

  function stop() {
    running.current?.abort();
    running.current = null;
    setBusy(false);
    setEntries(list => list.filter(entry => !(entry.type === "answer" && entry.text === null) && !(entry.type === "ask" && !entry.answer) && !((entry.type === "need" || entry.type === "pick") && entry.answer === undefined))
      .map((entry): Entry => entry.type === "agent" && ["work", "idle"].includes(entry.mood) ? { ...entry, mood: "none", status: ["Stopped"] } : entry.type === "job" && entry.state === "run" ? { ...entry, state: "fail", finding: ["stopped"] } : entry.type === "trail" ? { ...entry, running: false } : entry.type !== "check" ? entry : { ...entry, steps: entry.steps.map(item => item.state === "run" ? { ...item, state: "fail" as const, note: ["stopped"] as Line } : item) }));
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setDraft(text.trim().slice(0, 2000));
    } catch { /* The browser refused. The person can still paste by hand. */ }
    input.current?.focus();
  }

  const firstPicture = (list: FileList | undefined) => [...list ?? []].find(file => file.type.startsWith("image/"));
  function pastePicture(event: ClipboardEvent) {
    const file = firstPicture(event.clipboardData?.files);
    if (!file) return;
    event.preventDefault();
    void checkPicture(file);
  }
  function dropPicture(event: DragEvent) {
    event.preventDefault();
    const file = firstPicture(event.dataTransfer?.files);
    if (file) void checkPicture(file);
  }

  // The box on the front page hands over what was pasted. It never travels in the link.
  useEffect(() => {
    if (location.hash === "#perisai") setAgent(true);
    if (location.hash === "#money") { setMoney(true); setHint("Paste a transaction ID"); }
    let pasted: string | null = null;
    try {
      pasted = sessionStorage.getItem("solshield-paste");
      sessionStorage.removeItem("solshield-paste");
    } catch { /* The browser blocks storage. */ }
    if (pasted) setHanded(pasted.slice(0, 2000));
  }, []);
  // One render later, so the answer comes in the reader's own language.
  useEffect(() => { if (handed) void run(handed); }, [handed]);

  const send = () => void (needing ? answerNeed(draft) : run(draft));
  const submit = (event: FormEvent) => { event.preventDefault(); send(); };
  // The box grows with a longer story.
  useEffect(() => { const box = input.current; if (box) { box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight, 168) + "px"; } }, [draft, entries.length, agent]);
  const current = facts.current;
  const hints = !entries.length || !current ? money ? START_MONEY : agent ? START_AGENT : START
    : current.kind === "link" ? ["danger", "look"].includes(verdictFor(current).level) ? AFTER_LINK : AFTER_SITE
    : current.kind === "token" ? AFTER_COIN : current.kind === "transaction" ? AFTER_TX : current.kind === "case" ? current.parts.some(part => part.kind === "trail") ? AFTER_TRAIL : AFTER_LINK : current.kind === "trail" || current.kind === "cause" ? AFTER_TRAIL : current.kind === "image" ? AFTER_LINK
    : current.permissions || verdictFor(current).level === "danger" ? AFTER_RISK : current.tokens.length ? AFTER_TOKENS : AFTER_CLEAR;

  const shown = [...entries].reverse().find(entry => entry.type === "result" || (entry.type === "say" && entry.tone === "alarm"));
  const signal: Signal = busy && !waiting ? "scan" : !shown ? "ready" : shown.type === "result" ? SIGNAL[verdictFor(shown.facts).level] : "danger";
  const started = entries.length > 0;

  const questions = <div className={s.hints}>
    {busy ? <button type="button" className={s.stop} onClick={stop}><X size={16} aria-hidden="true" /> {t("Stop")}</button> : <>
      {!started && <button type="button" onClick={example}>{t("Show me an example")}</button>}
      {hints.map(item => <button key={item} type="button" onClick={() => tap(item)}>{t(item)}</button>)}
    </>}
  </div>;
  const form = <form className={s.form} onSubmit={submit}>
    <textarea ref={input} rows={1} value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} aria-label={t("Address, link, transaction or question")}
      onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (draft.trim() && (!busy || needing)) send(); } }}
      placeholder={t(needing ? NEEDS[needing.what].hint : started ? "Paste or ask" : agent && hint === "Paste or ask" ? "Tell me here" : hint)} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} />
    <input ref={files} type="file" accept={PICTURES} hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void checkPicture(file); }} />
    {!draft && <button type="button" className={s.picture} disabled={busy} onClick={() => files.current?.click()} aria-label={t("Send a screenshot")} title={t("Send a screenshot")}><ImageUp size={22} aria-hidden="true" /></button>}
    {!draft ? <button type="button" className={s.send} onClick={() => void paste()}>{t("Paste")}</button>
      : <button type="submit" className={s.send} disabled={(busy && !needing) || !draft.trim()} aria-label={t(needing ? "Send" : "Check")}>{t(needing ? "Send" : "Check")}<ArrowUp size={20} aria-hidden="true" /></button>}
  </form>;

  return <section className={s.console} data-signal={signal} data-started={started || undefined} data-agent={agent || undefined} aria-label={t("Wallet terminal")} onPaste={pastePicture} onDragOver={event => event.preventDefault()} onDrop={dropPicture}>
    {top}
    <ScanFigure signal={signal} className={s.figure} />
    <div className={s.work}>
      <div className={started ? s.hidden : s.intro}>{agent ? <>
        <ShieldGuard mood="good" className={s.hello} label={t("Perisai, the SolShield agent")} />
        <h1>{t("What happened?")}</h1>
        <p>{t("I’m Perisai, Indonesian for “shield”. Tell me in your own words, or paste a wallet, link or transaction. I only read, so I can’t touch your money.")}</p>
      </> : intro}</div>
      <div className={s.log} ref={log} onWheel={() => { readerScrolled.current = true; }} onTouchMove={() => { readerScrolled.current = true; }} role="log" aria-live="polite" tabIndex={started ? 0 : -1} aria-label={t("Conversation")}>
        {turns.map(turn => <div key={turn[0].id} className={s.turn}>{turn.map(entry => {
          if (entry.type === "you") return <p key={entry.id} className={s.you}><Decode text={entry.text} />{entry.picture && <img src={entry.picture} alt="" />}</p>;
          if (entry.type === "say") return <div key={entry.id} className={entry.tone ? s.say + " " + s.warn : s.say}>{entry.lines.map((line, i) => <p key={i}>{say(line)}</p>)}
            {entry.go && <p className={s.links}><Link href={entry.go.href}>{say(entry.go.label)} <ArrowRight size={18} aria-hidden="true" /></Link></p>}</div>;
          if (entry.type === "check") return <Steps key={entry.id} steps={entry.steps} done={entry.done} say={say} />;
          if (entry.type === "answer") return <Answer key={entry.id} text={entry.text} ai={entry.ai} thinking={t("Thinking…")} />;
          if (entry.type === "trail") return <Trail key={entry.id} entry={entry} say={say} />;
          if (entry.type === "agent") return <div key={entry.id} className={s.agent}><ShieldGuard mood={entry.mood} className={s.face} label={t("Perisai, the SolShield agent")} /><p><strong>Perisai</strong><span role="status">{say(entry.status)}</span></p></div>;
          if (entry.type === "note") return <p key={entry.id} className={s.told} data-told="">{entry.text}</p>;
          if (entry.type === "job") return <div key={entry.id} className={s.job} data-state={entry.state} data-told="">{entry.state === "run" ? <Pulse /> : <span className={s.mark} aria-hidden="true" />}<p>{say(entry.label)}{entry.finding && <small>{say(entry.finding)}</small>}</p></div>;
          if (entry.type === "need") return <div key={entry.id} className={s.need} data-told="">{entry.text && <p>{entry.text}</p>}<p>{t(NEEDS[entry.what].line)}</p>
            {entry.answer === undefined ? <button type="button" onClick={() => void answerNeed(null)}>{t("I don’t have it")}</button> : <p className={s.you}><Decode text={entry.answer ?? t("I don’t have it")} /></p>}</div>;
          if (entry.type === "pick") return <PickLoss key={entry.id} entry={entry} say={say} onPick={loss => chosen.current?.(loss)} />;
          if (entry.type === "ask") return <Ask key={entry.id} entry={entry} say={say} onAnswer={values => reply.current?.(values)} />;
          return <Result key={entry.id} entry={entry} say={say} onFollow={busy ? undefined : follow} onExplain={busy ? undefined : explain} />;
        })}</div>)}
      </div>
      <div className={s.dock}>
        {started && questions}
        {form}
        {!started && <>
          <div className={s.kinds}>
            {KINDS.map(({ name, hint: text, Icon }) => <button key={name} type="button" aria-pressed={hint === text} onClick={() => { setHint(text); input.current?.focus(); }}><Icon size={20} aria-hidden="true" />{t(name)}</button>)}
            <button type="button" onClick={() => files.current?.click()}><ImageUp size={20} aria-hidden="true" />{t("Screenshot")}</button>
          </div>
          {questions}
        </>}
        <p className={s.note}>{t("We only read. Never send your recovery phrase, not even in a picture.")}</p>
      </div>
    </div>
  </section>;
}

const SCRAMBLE = "0123456789abcdefABCDEF";

/** Long addresses fall into place, letter by letter. Plain questions just appear. */
function Decode({ text }: { text: string }) {
  const long = /^\S{24,}$/.test(text);
  const [fixed, setFixed] = useState(long ? 0 : text.length);
  useEffect(() => {
    if (!long || matchMedia("(prefers-reduced-motion: reduce)").matches) { setFixed(text.length); return; }
    const timer = setInterval(() => setFixed(count => { if (count >= text.length) clearInterval(timer); return count + Math.ceil(text.length / 16); }), 34);
    return () => clearInterval(timer);
  }, [long, text]);
  if (fixed >= text.length) return <span>{text}</span>;
  return <span><span className={s.hidden}>{text}</span><span aria-hidden="true">{text.slice(0, fixed)}<i>{[...text.slice(fixed)].map((_, i) => SCRAMBLE[(i * 7 + fixed * 13) % SCRAMBLE.length]).join("")}</i></span></span>;
}

function Answer({ text, ai, thinking }: { text: string | null; ai?: boolean; thinking: string }) {
  if (text === null) return <p className={s.thinking}><Pulse /> {thinking}</p>;
  let word = 0;
  return <div className={s.answer}>
    {ai && <p className={s.by}><span className={s.veniceMark} aria-hidden="true" />Venice AI</p>}
    {text.split(/\n+/).map((line, i) => <p key={i}>{line.split(" ").map((part, k) => <span key={k} style={{ animationDelay: Math.min(word++, 80) * 18 + "ms" }}>{part + " "}</span>)}</p>)}
  </div>;
}

const Pulse = () => <span className={s.pulse} aria-hidden="true"><i /><i /><i /><i /></span>;

type SayLine = (line: Line) => string;

/** Every step while it runs. One line once it's done, so the result is what people see. */
function Steps({ steps, done, say }: { steps: Step[]; done?: boolean; say: SayLine }) {
  const list = <ul className={s.steps}>{steps.map(item => <li key={item.id} data-state={item.state}>
    {item.state === "run" ? <Pulse /> : <span className={s.mark} aria-hidden="true" />}<span>{say(item.label)}</span><em>{item.state === "run" ? say(["Checking…"]) : item.note && say(item.note)}</em></li>)}</ul>;
  if (!done || steps.length < 2) return list;
  return <details className={s.done}><summary>{say(["{0} checks done", steps.length])}<ChevronDown size={18} aria-hidden="true" /></summary>{list}</details>;
}

const ends = (address: string) => address.slice(0, address.startsWith("0x") ? 6 : 4) + "…" + address.slice(-4);

/** The way the money went, one stop under the other. */
const scrolling = (): ScrollBehavior => matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

function Trail({ entry, say }: { entry: Pick<Extract<Entry, { type: "trail" }>, "steps" | "proofs" | "running">; say: SayLine }) {
  return <ol className={s.trail} data-running={entry.running || undefined} aria-label={say(["The way the money went"])}>
    {entry.steps.map((step, index) => {
      const proof = entry.proofs[index], later = index ? gap(entry.steps[index - 1].time, step.time) : null;
      return <li key={index} data-place={step.place?.kind ?? step.kind}>
        <span className={s.node} aria-hidden="true" />
        <p>{say(stepLine(step))}{later && <em>{say(later)}</em>}</p>
        <small>{step.network} · {step.kind === "swap" ? say(["stays in the same wallet"]) : step.place && step.kind !== "move" ? step.place.name : ends(proof.to)}{step.mixed && <> · {say(["mixed with other money"])}</>}{step.place?.kind === "reported" && <b>{say(["reported before"])}</b>} · <a href={proof.url} target="_blank" rel="noreferrer noopener">{say(["Proof"])}</a></small>
      </li>;
    })}
    {entry.running && <li className={s.next}><Pulse /><p>{say([entry.steps.length ? "Looking for the next step…" : "Finding where it started…"])}</p></li>}
  </ol>;
}

/** Everything an exchange or the police need, as plain text. */
function CopyReport({ facts, proofs, say }: { facts: TrailFacts; proofs: TrailProof[]; say: SayLine }) {
  const [state, setState] = useState<"done" | "failed" | null>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(trailReport(facts, proofs)); setState("done"); }
    catch { setState("failed"); }
  }
  return <button type="button" className={s.main} onClick={() => void copy()}>{state === "done" ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
    <span aria-live="polite">{say([state === "done" ? "Report copied" : state === "failed" ? "Couldn’t copy. Try again." : "Copy the report"])}</span></button>;
}

/** One question at a time. Once answered, only the answer stays. */
function Ask({ entry, say, onAnswer }: { entry: Extract<Entry, { type: "ask" }>; say: SayLine; onAnswer: (values: string[]) => void }) {
  const { text, many, options } = QUESTIONS[entry.question], [picked, setPicked] = useState<string[]>([]);
  if (entry.answer) return <p className={s.answered}><span>{say(text)}</span>{options.filter(item => entry.answer!.includes(item.value)).map(item => <b key={item.value}>{say(item.label)}</b>)}</p>;
  const toggle = (value: string) => setPicked(list => value === "none" ? list.includes("none") ? [] : ["none"] : list.includes(value) ? list.filter(item => item !== value) : [...list.filter(item => item !== "none"), value]);
  return <div className={s.ask} data-ask="" role="group" aria-label={say(text)}>
    <p>{say(text)}{many && <small>{say(["Pick everything that fits."])}</small>}</p>
    {options.map(item => <button key={item.value} type="button" aria-pressed={many ? picked.includes(item.value) : undefined} onClick={() => many ? toggle(item.value) : onAnswer([item.value])}>
      {many && <i aria-hidden="true">{picked.includes(item.value) && <Check size={15} />}</i>}{say(item.label)}</button>)}
    {many && <button type="button" className={s.main} disabled={!picked.length} onClick={() => onAnswer(picked)}>{say(["Show me the cause"])}</button>}
    <small>{say(["We don’t store your answers."])}</small>
  </div>;
}

/** Only the owner knows which payment they didn't make. */
function PickLoss({ entry: { losses, answer }, say, onPick }: { entry: Extract<Entry, { type: "pick" }>; say: SayLine; onPick: (loss: Loss | null) => void }) {
  const single = losses.length === 1, text: Line = [single ? "Did you make this payment yourself?" : "Which payment did you not make?"], none: Line = [single ? "Yes, that was me" : "I made all of these"];
  if (answer !== undefined) return <p className={s.answered}><span>{say(text)}</span><b>{answer ? say(lossLine(answer)) : say(none)}</b></p>;
  return <div className={s.ask} data-ask="" role="group" aria-label={say(text)}>
    <p>{say(text)}</p>
    {losses.map(loss => <button key={loss.id} type="button" onClick={() => onPick(loss)}><span>{single && <>{say(["No, that wasn’t me"])}<br /></>}{say(lossLine(loss))}
      <small>{loss.network}, {say(["to {0}", loss.to])}{loss.taken && <>, {say(["taken by someone else with a permission"])}</>}{loss.more > 0 && <>, {say(loss.more === 1 ? ["and 1 more"] : ["and {0} more", loss.more])}</>}</small></span></button>)}
    <button type="button" onClick={() => onPick(null)}>{say(none)}</button>
  </div>;
}

function Result({ entry, say, onFollow, onExplain }: { entry: Extract<Entry, { type: "result" }>; say: SayLine; onFollow?: (id: string) => void; onExplain?: (id: string) => void }) {
  const { level, title, points } = verdictFor(entry.facts);
  const numbers = readouts(entry.facts), rest = numbers.length ? points.filter(([text]) => !SHOWN_AS_NUMBER.has(text)) : points;
  const top = entry.facts.kind === "wallet" ? entry.facts.top : [], todo = entry.facts.kind === "cause" ? causeSteps(entry.facts) : entry.facts.kind === "case" ? caseStepsFor(entry.facts, verdictFor) : [];
  const trail = entry.facts.kind === "trail" ? entry.facts : entry.trail;
  return <section className={s.result} data-level={level} data-ended={["trail", "cause", "case"].includes(entry.facts.kind) || undefined}>
    {entry.example && <p className={s.example}>{say(["Example, not a real wallet"])}</p>}
    <h2>{say(title)}</h2>
    {numbers.length > 0 && <dl className={s.numbers}>{numbers.map(({ value, label }) => <div key={label[0]}><dt>{say(label)}</dt><dd>{value}</dd></div>)}</dl>}
    <ul>{rest.map((point, i) => <li key={i}>{say(point)}</li>)}</ul>
    {todo.length > 0 && <div className={s.todo}><h3>{say(["Do this now, in this order"])}</h3><ol>{todo.map((line, i) => <li key={i}>{say(line)}</li>)}</ol></div>}
    <div className={s.links}>{entry.follow && <button type="button" className={s.main} disabled={!onFollow} onClick={() => onFollow?.(entry.follow!)}><Route size={20} aria-hidden="true" />{say(["Follow the money"])}</button>}
      {entry.cause && <button type="button" className={s.second} disabled={!onExplain} onClick={() => onExplain?.(entry.cause!)}><KeyRound size={20} aria-hidden="true" />{say(["How did they get in?"])}</button>}
      {entry.proofs && trail && <CopyReport facts={trail} proofs={entry.proofs} say={say} />}
      {entry.go.map(item => <Link key={item.href} href={item.href}>{say(item.label)} <ArrowRight size={18} aria-hidden="true" /></Link>)}
      <ShareResult facts={entry.facts} tokenAddress={entry.tokenAddress} example={entry.example} say={say} /></div>
    {entry.trail && entry.proofs && <details className={s.list}><summary>{say(["The way the money went"])}<ChevronDown size={18} aria-hidden="true" /></summary><Trail entry={{ steps: entry.trail.steps, proofs: entry.proofs, running: false }} say={say} /></details>}
    {top.length > 0 && <details className={s.list}><summary>{say(["Who can take what"])}<ChevronDown size={18} aria-hidden="true" /></summary><table><tbody>{top.map((item, i) => <tr key={i}>
      <th scope="row">{item.token === "unnamed token" ? say(["unnamed token"]) : item.token}</th>
      <td>{item.spender ?? say([item.personal ? "a personal wallet" : "an app we don’t know"])}<small>{item.network}</small></td>
      <td>{item.exploited ? <b>{say(["known hack"])}</b> : item.unlimited ? <b>{say(["no limit"])}</b> : say(["limited"])}</td></tr>)}</tbody></table></details>}
  </section>;
}
