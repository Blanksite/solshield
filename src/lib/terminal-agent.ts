import { hideAddresses, record, type Line } from "./terminal-text";
import { ABOUT, type About, type CaseFacts, type CasePart } from "./terminal-case";
import { cleanFacts, findPasted, verdictFor, type TerminalFacts } from "./wallet-terminal";

/*
 * Perisai, the agent of the terminal. A person tells what happened, and Perisai picks the next check until there is
 * an answer. The code below lists what may be done next. The AI only picks from that list, and without the AI fixed
 * rules pick. What a check means is always decided by the same rules as everywhere else.
 */

export const MAX_CHECKS = 6;
const MAX_ASKS = 3;

export type ItemKind = "wallet" | "link" | "payment";
/** Something the person pasted, or that a check found. The AI only sees the name, such as "wallet 1". */
export interface Item { ref: string; kind: ItemKind; value: string; host?: string }
export type Check = "wallet" | "payments" | "cause" | "trail" | "payment" | "link";
export type AskFor = "wallet" | "link";

export interface DoneCheck {
  check: Check; ref: string; facts: TerminalFacts | null;
  /** Only for the search through recent payments: how many stood out, and whether the person recognized theirs. */
  found?: number; picked?: boolean;
}
export interface Case {
  /** What the person wrote, with a name in place of every address. */
  story: string[];
  about: About | null;
  items: Item[];
  done: DoneCheck[];
  asked: AskFor[];
  declined: AskFor[];
}
export type Choice = `${Check} ${string}` | `ask ${AskFor}` | "finish";

export const newCase = (): Case => ({ story: [], about: null, items: [], done: [], asked: [], declined: [] });

/** Adds a message, and gives everything pasted in it a name. */
export function hear(state: Case, text: string): Case {
  const items = [...state.items];
  let told = text;
  for (const { kind, value, raw, host } of findPasted(text)) {
    let item = items.find(old => old.kind === kind && old.value === value);
    if (!item) items.push(item = { ref: `${kind} ${items.filter(old => old.kind === kind).length + 1}`, kind, value, ...(host ? { host } : {}) });
    told = told.replaceAll(raw, `[${item.ref}]`);
  }
  return { ...state, items, story: [...state.story, hideAddresses(told).replace(/\s+/g, " ").trim().slice(0, 600)].slice(-6) };
}

export function addItem(state: Case, kind: ItemKind, value: string): Case {
  if (state.items.some(item => item.kind === kind && item.value === value)) return state;
  return { ...state, items: [...state.items, { ref: `${kind} ${state.items.filter(item => item.kind === kind).length + 1}`, kind, value }] };
}

/* What may happen next? */

export function choices(state: Case): Choice[] {
  const { about, items, done, asked, declined } = state;
  const did = (check: Check, ref: string) => done.some(item => item.check === check && item.ref === ref);
  const has = (kind: ItemKind) => items.some(item => item.kind === kind);
  const list: Choice[] = [];
  // Someone who gave their phrase away can't wait for a check.
  if (about === "question" || about === "other" || about === "phrase") return ["finish"];
  if (done.length < MAX_CHECKS) {
    for (const { kind, ref } of items) {
      if (kind === "wallet") {
        if (about === "lost" && !has("payment") && !did("payments", ref)) list.push(`payments ${ref}`);
        if (!did("wallet", ref)) list.push(`wallet ${ref}`);
      } else if (kind === "link") {
        if (!did("link", ref)) list.push(`link ${ref}`);
      } else {
        if (about === "lost" && !did("cause", ref)) list.push(`cause ${ref}`);
        if (about === "lost" && !did("trail", ref)) list.push(`trail ${ref}`);
        if (about !== "lost" && !did("payment", ref)) list.push(`payment ${ref}`);
      }
    }
    if (asked.length < MAX_ASKS) {
      if (!has("wallet") && !has("payment") && !declined.includes("wallet")) list.push("ask wallet");
      if (!has("link") && !declined.includes("link") && (about === "scam" || about === "lost")) list.push("ask link");
    }
  }
  // Without any check there is nothing to say yet.
  if (done.length || !list.length) list.push("finish");
  return list;
}

const MENTIONS_LINK = /\b(?:links?|sites?|website|web|airdrop|claim|mint|situs|klaim|lien|clicked|klik|cliqu)/i;

/** The order we would follow ourselves. Used when the AI can't be reached, or answers with something else. */
export function ruleChoice(state: Case): Choice {
  const list = choices(state), first = (...starts: string[]) => { for (const start of starts) { const hit = list.find(item => item.startsWith(start)); if (hit) return hit; } return null; };
  const told = state.story.join(" "), link = MENTIONS_LINK.test(told);
  if (state.about === "lost") return first("payments", "cause", "trail", ...(state.items.some(item => item.kind !== "link") ? [] : ["ask wallet"]), "wallet", "link", ...(link ? ["ask link"] : [])) ?? "finish";
  if (state.about === "scam") return first("link", "payment", "wallet", ...(state.items.length ? [] : ["ask link"])) ?? "finish";
  return first("wallet", "link", "payment", ...(state.items.length ? [] : ["ask wallet"])) ?? "finish";
}

const WORDS: [About, RegExp][] = [
  ["phrase", /\b(?:typed|entered|gave|shared|sent|put|ketik|masukin|masukkan|kasih|kirim|ingevuld|ingevoerd|gegeven|gedeeld|saisi|tapé|donné|partagé)\b.{0,60}\b(?:seed|recovery phrase|secret phrase|private key|frasa|herstelzin|privésleutel|phrase de récupération|clé privée)/i],
  // The other way around: "mijn herstelzin ingevuld op een site".
  ["phrase", /\b(?:seed phrase|recovery phrase|secret phrase|private key|frasa(?: pemulihan)?|herstelzin|privésleutel|phrase de récupération|clé privée)\b.{0,40}\b(?:typed|entered|given|shared|sent|leaked|diketik|dikasih|dikirim|ketahuan|bocor|ingevuld|ingevoerd|gegeven|gedeeld|gelekt|saisie?|tapée?|donnée?|partagée?)\b/i],
  ["lost", /\b(?:gone|missing|stolen|stole|drained|hacked|emptied|disappeared|lost|took|hilang|dicuri|kecurian|dikuras|dibobol|raib|lenyap|kena hack|kehack|weg|gestolen|leeggehaald|gehackt|kwijt|verdwenen|volé|volés|disparu|piraté|vidé|perdu)\b/i],
  ["scam", /\b(?:scam|legit|fake|phishing|trust|penipuan|penipu|palsu|nipu|asli|oplichting|oplichter|nep|betrouwbaar|arnaque|escroc|faux|fiable)\b/i],
  ["buy", /\b(?:buy|invest|ape|beli|kopen|kope|acheter|investir)\b/i],
  ["wallet", /\b(?:check|safe|permissions?|approvals?|cek|izin|aman|controleer|toestemming(?:en)?|veilig|vérifie[rz]?|autorisations?)\b/i],
];
/** "What is a permission?" wants an explanation, not a check. */
const EXPLAIN = /^\W*(?:what(?:'s|’s| is| are| does)\s+(?:an?\s+)?(?!my\b|this\b|wrong\b|happen)|apa (?:itu|artinya|maksud)|wat (?:is|zijn|betekent)\s+(?:een\s+)?(?!mijn\b|dit\b|er\b)|c['’]est quoi|qu['’]est-ce qu)/i;
/** A rough guess from the words, for when the AI can't be reached. */
export function guessAbout(state: Case): About {
  const told = state.story.join(" "), hit = WORDS.find(([, words]) => words.test(told))?.[0];
  if (!state.items.length && (!hit || hit === "wallet" || hit === "buy") && EXPLAIN.test(told)) return "question";
  return hit ?? (state.items.length ? "wallet" : "question");
}

/* What reaches the server and the AI */

/** Everything except what the names stand for. */
export const caseForServer = (state: Case) => ({ ...state, items: state.items.map(({ ref, kind, host }) => ({ ref, kind, host })) });

const REF = /^(wallet|link|payment) \d$/, CHECKS = ["wallet", "payments", "cause", "trail", "payment", "link"] as const;

export function cleanCase(value: unknown): Case | null {
  const raw = record(value), list = (item: unknown, max: number) => (Array.isArray(item) ? item : []).slice(0, max);
  const story = list(raw.story, 6).flatMap(item => typeof item === "string" && item.trim() ? [hideAddresses(item.trim().slice(0, 600))] : []);
  if (!story.length) return null;
  const asks = (item: unknown) => list(item, 4).filter((ask): ask is AskFor => ask === "wallet" || ask === "link");
  return {
    story, about: ABOUT.find(item => item === raw.about) ?? null, asked: asks(raw.asked), declined: asks(raw.declined),
    items: list(raw.items, 8).flatMap((item): Item[] => {
      const row = record(item), ref = typeof row.ref === "string" && REF.test(row.ref) ? row.ref : null;
      const host = typeof row.host === "string" && /^[a-z0-9.-]{3,120}$/i.test(row.host) ? row.host.toLowerCase() : undefined;
      return ref ? [{ ref, kind: ref.split(" ")[0] as ItemKind, value: "", ...(host ? { host } : {}) }] : [];
    }),
    done: list(raw.done, MAX_CHECKS).flatMap((item): DoneCheck[] => {
      const row = record(item), check = CHECKS.find(name => name === row.check), ref = typeof row.ref === "string" && REF.test(row.ref) ? row.ref : null;
      return check && ref ? [{ check, ref, facts: row.facts ? cleanFacts(row.facts) : null, ...(typeof row.found === "number" ? { found: Math.min(9, Math.max(0, Math.trunc(row.found))) } : {}), ...(row.picked === true ? { picked: true } : {}) }] : [];
    }),
  };
}

const plain = ([text, ...values]: Line) => text.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));

/** Only our own conclusions. What a website says about itself never reaches the AI that picks the next check. */
export function describeCase(state: Case): string {
  const done = state.done.map(({ check, ref, facts, found, picked }) => {
    if (check === "payments") return { check: `payments ${ref}`, result: !found ? "No payment stood out." : picked ? "The person recognized the payment they didn't make." : "Some payments stood out, but the person made all of them." };
    if (!facts) return { check: `${check} ${ref}`, result: "Could not be read right now." };
    const { title, points } = verdictFor(facts);
    return { check: `${check} ${ref}`, result: plain(title), details: points.filter(([text]) => !text.includes("calls itself")).slice(0, 6).map(plain) };
  });
  return [
    "STORY: " + JSON.stringify(state.story),
    "HAVE: " + (state.items.map(item => item.ref + (item.host ? ` (${item.host})` : "")).join(", ") || "nothing yet"),
    "DONE: " + JSON.stringify(done),
    ...(state.declined.length ? ["CAN'T GIVE: " + state.declined.join(", ")] : []),
    ...(state.about ? ["ABOUT: " + state.about] : []),
    "CAN DO: " + JSON.stringify(state.about ? choices(state) : [...new Set(ABOUT.flatMap(about => choices({ ...state, about })))]),
  ].join("\n");
}

/** What all checks together say. */
export function closeCase(state: Case): CaseFacts {
  const parts = state.done.flatMap(({ facts }) => facts && facts.kind !== "case" && facts.kind !== "image" ? [facts as CasePart] : []);
  const looked = state.done.find(item => item.check === "payments");
  return { kind: "case", about: state.about ?? "wallet", parts, unfound: !!looked && !looked.picked && !state.items.some(item => item.kind === "payment") };
}
