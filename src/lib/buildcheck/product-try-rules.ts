import { sameProjectHost } from "./project-link";
import { LOGIN_PATH } from "./site-state";

/**
 * The rules for trying a stranger's product like a careful visitor.
 * Everything that decides what our browser may press, what it may type and how an answer
 * is judged lives here, away from the browser, so each rule can be tested on its own.
 */

export type FieldKind = "chat" | "coin" | "search";

export interface PageField {
  index: number;
  tag: string;
  type: string;
  autocomplete: string;
  /** Placeholder, label, name and id joined together. */
  hints: string;
  /** The same form also asks for an email, a password, a phone number or a card. */
  privateForm: boolean;
}

export interface PageButton {
  index: number;
  label: string;
  kind: "button" | "link";
  href: string | null;
}

export interface PageNumber {
  key: string;
  text: string;
  near: string;
}

/** Fields that ask for something personal, or that publish what is typed. We never touch them. */
const PRIVATE_FIELD =
  /e-?mail|password|passphrase|seed|mnemonic|recovery|private.?key|secret|api.?key|phone|telegram|whatsapp|card|cvv|iban|amount|quantity|price|slippage|referral|refer|invite|coupon|promo|captcha|username|user name|full name|first name|last name|your name|birth|country|comment|feedback|review|post something|tweet|caption/i;
const CHAT_FIELD =
  /\bask\b|\bprompt\b|\bchat\b|\btalk to\b|how can (?:i|we) help|what (?:do|would|can|should) (?:you|i|we)|(?:type|write|enter|send)(?: me)?(?: a| your| an)? (?:message|question)|\bmessage (?:the |our )?(?:ai|agent|assistant|bot|\w+(?:ai|gpt|bot))\b/i;
/** Each request costs the project real money there, and a text answer is never expected. */
const MEDIA_FIELD = /\b(?:images?|videos?|music|songs?|logos?|photos?|pictures?|art|avatars?|memes?|3d|website|app)\b/i;
const AI_PAGE = /\b(?:ai|a\.i\.|agent|assistant|chatbot|llm|gpt|model|copilot)\b/i;
/** Real people read these, so a test message does not belong there. */
const PEOPLE_CHAT = /\b(?:live chat|global chat|community chat|public chat|chat ?room|trollbox|support team|contact us|guest ?book)\b/i;
const COIN_FIELD = /\b(?:token|coin|mint|contract)\b.*\b(?:address|ca|id|here)\b|\baddress\b.*\b(?:token|coin|mint|contract)\b|\bCA\b|\bmint address\b|paste (?:a |any |the )?(?:token|coin|mint|contract|address)/;
const SEARCH_FIELD = /\bsearch\b|\bfind\b|\blook ?up\b/i;

export function readField(field: PageField, pageText: string): FieldKind | null {
  if (field.privateForm || /^(?:cc-|email|tel|username|name|current-password|new-password|one-time-code|street|postal)/i.test(field.autocomplete)) return null;
  if (field.tag === "input" && !["", "text", "search"].includes(field.type)) return null;
  const hints = field.hints.replace(/[_-]+/g, " ");
  if (PRIVATE_FIELD.test(hints) || /\b(?:docs?|documentation|articles?|blog|help cent(?:er|re)|faqs?)\b/i.test(hints)) return null;
  if (COIN_FIELD.test(hints) || COIN_FIELD.test(hints.toLowerCase())) return "coin";
  if (field.type === "search" || SEARCH_FIELD.test(hints)) return "search";
  if (/wallet/i.test(hints) || MEDIA_FIELD.test(hints)) return null;
  if (CHAT_FIELD.test(hints) && AI_PAGE.test(hints + " " + pageText) && !PEOPLE_CHAT.test(hints + " " + pageText)) return "chat";
  return null;
}

export interface Probe {
  /** Typed into the field. */
  ask: string;
  /** How the step names it to a reader. */
  shown: string;
  /** A right answer contains this. */
  expect: RegExp;
}

const SOLANA_COINS: Probe[] = [
  { ask: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", shown: "USDC", expect: /\bUSDC\b|\bUSD Coin\b/i },
  { ask: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", shown: "Bonk", expect: /\bbonk\b/i },
];
const EVM_COINS: Probe[] = [
  { ask: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", shown: "USDC", expect: /\bUSDC\b|\bUSD Coin\b/i },
  { ask: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", shown: "WETH", expect: /\bWETH\b|\bWrapped Ether\b/i },
];
/** Nobody can answer both of these with one prepared sentence. */
const QUESTIONS: Probe[] = [
  { ask: "What is 17 + 25? Reply with the number only.", shown: "What is 17 + 25?", expect: /(?<![\d.,$])42(?![\d,]|\.\d)/ },
  { ask: "What is the capital of Japan? Reply with one word.", shown: "What is the capital of Japan?", expect: /\btokyo\b/i },
];
export const NONSENSE = "zqxvkwj";

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function probesFor(kind: FieldKind, field: PageField, pageText: string, headings: string[]): Probe[] {
  if (kind === "chat") return QUESTIONS;
  if (kind === "coin") return /\b0x|\b(?:evm|erc-?20|ethereum|base chain)\b/i.test(field.hints) && !/solana|\bspl\b/i.test(field.hints) ? EVM_COINS : SOLANA_COINS;
  // Search for a word that the page itself uses, so a working search has something to find.
  const own = headings.flatMap(line => line.match(/\b[A-Za-z]{4,12}\b/g) ?? [])
    .find(word => !field.hints.toLowerCase().includes(word.toLowerCase()) && !/^(?:search|with|your|this|that|from|into|what|when|have|more|about|welcome|sign|connect|wallet|explore|discover|latest|trending|popular|featured|results?|home|menu|docs|terms|privacy|price|name|rank)$/i.test(word));
  const word = own ?? (/solana|\bsol\b/i.test(pageText) ? "solana" : "bitcoin");
  return [{ ask: word, shown: word, expect: new RegExp(escape(word), "i") }, { ask: NONSENSE, shown: NONSENSE, expect: new RegExp(NONSENSE, "i") }];
}

/** Lines that were not on the page before, without the words we typed ourselves. */
export function newLines(before: string[], after: string[], typed: Probe | null): string[] {
  const seen = new Map<string, number>();
  for (const line of before) seen.set(line, (seen.get(line) ?? 0) + 1);
  const fresh: string[] = [];
  for (const line of after) {
    const left = seen.get(line) ?? 0;
    if (left > 0) { seen.set(line, left - 1); continue; }
    const own = typed ? line.split(typed.ask).join(" ").replace(/\s+/g, " ").trim() : line;
    if (own) fresh.push(own);
  }
  return fresh;
}

export const isRight = (probe: Probe, fresh: string[]) => fresh.some(line => probe.expect.test(line));

/** The product is still working on its answer. */
export const isWaiting = (line: string) => WAITING.test(line);
const WAITING = /^(?:thinking|loading|generating|searching|analy[sz]ing|scanning|checking|typing|please wait|one moment)\b.{0,24}$/i;
const NO_ANSWER =
  /sign ?in|log ?in|connect (?:your |a )?wallet|too many|rate limit|try again|limit reached|out of credits|insufficient|upgrade|unavailable|something went wrong|error|failed|subscribe|can(?:no|['’])t (?:help|answer)|cannot|unable to|only (?:help|answer|talk|discuss)|focus(?:ed)? on|outside (?:of )?my|not able to/i;

export const replyOf = (fresh: string[]) => fresh.filter(line => line.length > 1 && !WAITING.test(line)).join(" ").replace(/\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]m)?/gi, "").replace(/\s+/g, " ").trim();

const CHAT_ERROR = /\b(?:unexpected|internal|server|network) error\b|\ban error (?:has )?occurred\b|something went wrong|\b(?:please )?try again(?: later| in)?\b|too many requests|rate limit|limit reached|temporarily unavailable|(?:failed|unable) to (?:send|fetch|load|generate|get)/i;

/** A chat that took the question and reported a fault has not answered it, neither right nor wrong. */
export const isChatError = (fresh: string[]) => fresh.some(line => line.length <= 160 && CHAT_ERROR.test(line));

/** One prepared sentence for two different questions. A refusal or an error message is not that. */
export function isSameAnswer(first: string, second: string): boolean {
  return first.length >= 12 && first === second && !NO_ANSWER.test(first);
}

const ECHO = /^(?:["“”'‘’:.!]|\s|no|results?|matches|matching|found|nothing|search(?:ing|ed)?|showing|for|items?|\d+|we|could|n.t|did|not|find|any|you|with|query|term)*$/i;

/** A real search adds results for a word that exists and none for a word that does not. The page around it may show the word too. */
export function isRealSearch(afterWord: string[], afterNonsense: string[], word: Probe, before: string[] = []): boolean {
  const count = (lines: string[], text: string) => lines.filter(line => line === text).length;
  return wordHits(afterWord, word).some(line => count(afterWord, line) > count(afterNonsense, line)) || isRealFilter(before, afterWord, afterNonsense);
}

const NOTHING_FOUND = /\b(?:no|0|zero)\b.{0,24}\b(?:results?|match(?:es)?|found|items?|entries)\b|\bnothing\b.{0,12}\b(?:found|here|match)|\b(?:couldn.t|could not|did not|didn.t) find\b/i;

/**
 * Some lists filter by things that the rows do not print, such as a maker or a family name.
 * The word then keeps a few rows, and the nonsense empties the same list.
 */
function isRealFilter(before: string[], afterWord: string[], afterNonsense: string[]): boolean {
  if (!before.length || afterWord.length <= afterNonsense.length || before.length <= afterNonsense.length) return false;
  // Counters change with every search, so only the words of a line count.
  const words = (lines: string[]) => new Set(lines.map(line => line.replace(/\d[\d,.]*/g, "#")).filter(line => /\p{L}{3}/u.test(line)));
  const old = words(before);
  const kept = words(afterWord);
  const empty = words(afterNonsense);
  const rows = [...kept].filter(line => !empty.has(line));
  const extra = [...empty].filter(line => !kept.has(line));
  return rows.length >= 2 && extra.length <= 2 && afterNonsense.some(line => NOTHING_FOUND.test(line) && !old.has(line.replace(/\d[\d,.]*/g, "#")));
}

/** Lines that name the word, without the ones that only repeat it, such as "No results for…". */
export const wordHits = (lines: string[], word: Probe) =>
  lines.filter(line => word.expect.test(line) && (!ECHO.test(line.replace(word.expect, " ").trim()) || line.toLowerCase() === word.ask.toLowerCase()));

export type Wall = "login" | "wallet";
const LOGIN_WALL = /\b(?:sign in|log in|sign up|create (?:an |your )?account|continue with (?:google|github|x|twitter|email|discord|apple)|enter your email|access code|join (?:the )?waitlist|request access)\b/i;
const WALLET_WALL = /\b(?:connect (?:your |a |my )?(?:solana |crypto )?wallet|select (?:a |your )?wallet|choose (?:a |your )?wallet|walletconnect|phantom|solflare|backpack|metamask)\b/i;

/**
 * A door is a page or a window with little on it besides the request to sign in or to connect a wallet.
 * A working page that also has a "Connect wallet" button in its corner is not a door.
 */
export function readWall(url: string, shown: string[], hasUsableField: boolean): Wall | null {
  try {
    if (LOGIN_PATH.test(new URL(url).pathname)) return "login";
  } catch { return null; }
  const text = shown.join(" ").replace(/\s+/g, " ");
  if (!text || text.length > 600 || hasUsableField) return null;
  // A request is a button or a short line. A guide that explains wallets in full sentences asks for nothing.
  const requests = shown.filter(line => line.length <= 48 && line.split(" ").length <= 8);
  if (requests.some(line => WALLET_WALL.test(line))) return "wallet";
  return requests.some(line => LOGIN_WALL.test(line)) ? "login" : null;
}

/** Links to somewhere else on the same site only open a page, so any short one is safe to follow. */
const isPlainLink = (label: string, path: string) =>
  label.length <= 28 && label.split(" ").length <= 4 && path.split("/").filter(Boolean).length <= 2 && !ABOUT_ONLY.test(path.replace(/[-_/]+/g, " ")) && !/^home$|\d{3}/i.test(label);

const DOES_SOMETHING = /^(?:run|scan|check|analy[sz]e|simulate|calculate|generate|test|try|search|start|execute|compute|trace|inspect|compare|preview|ask|find|show|load|replay|verify|decode)\b/i;

/** A button that names a job, followed by new text with figures in it. A menu that opens is no result. */
export function isResult(button: PageButton, fresh: string[]): boolean {
  const text = fresh.join(" ");
  return button.kind === "button" && DOES_SOMETHING.test(cleanLabel(button.label)) && text.length >= 30 && /\d/.test(text);
}

const NEVER_PRESS =
  /\blaunch (?:(?:a |your |my |new )?(?:token|coin|meme)|with|on\b)|\b(?:connect|wallet|phantom|solflare|metamask|sign|login|log\s*in|register|buy|sell|swap|trade|trading|claim|airdrop|approve|mint|stake|unstake|deposit|withdraw|download|install|authori[sz]e|confirm|submit|delete|remove|logout|log\s*out|pay|purchase|order|checkout|transfer|bridge|send|donate|invest|presale|subscribe|join|post|publish|vote|like|follow|report|contact|email|book|schedule|apply|hire|bet|play|spin|reset|cancel|unsubscribe|upload|record|allow|share|invite|refer)\b/i;
/** Pages about the product instead of the product. */
const ABOUT_ONLY =
  /\b(?:source|docs?|documentation|guides?|how|learn|help|support|changelog|blog|news|white ?paper|litepaper|pricing|careers?|jobs|positions|roles|terms|privacy|policy|faqs?|about|team|roadmap|tokenomics|menu|sidebar|navigation|settings|language|theme|modal|dialog|panel|twitter|github|discord|telegram|community|partners?)\b/i;
const PRESS_ORDER: RegExp[] = [
  /^(?:(?:launch|open|enter|go to|use|try|start using|visit|run|test)(?: the| our| a)?(?: [\w.]+){0,3}|(?:live |view |see |watch |interactive |free )*demo|play ?ground|(?:web ?)?app|chat|start chatting|ask(?: [\w.]+){0,3})$/i,
  /^(?:dashboard|terminal|console|explorer|scan(?:ner)?|agents?|ai agents?|marketplace|markets|pools|leader ?board|rankings?|tools?|models|studio|workspace|simulator|calculator|generator|analy[sz]er|tracker|monitor|search|catalog|library|projects|apps)$/i,
  /^(?:explore(?: [\w.]+){0,3}|browse(?: [\w.]+){0,3}|get started|start(?: now| here| free)?|see it (?:live|in action)|view (?:all|more|live)(?: [\w.]+){0,2}|discover(?: [\w.]+){0,2})$/i,
  /^(?:stats|statistics|analytics|activity|feed|live|status|network|gallery|templates|examples|showcase|overview|features|products?)$/i,
];

/** Leads back to a chat that just showed an error. */
export const leadsToChat = (button: PageButton) =>
  /\bchat\b|^(?:try|start|ask|get started)\b/i.test(cleanLabel(button.label)) || /\/(?:chat|ask|agent)(?:\/|$)/i.test(button.href?.split(/[?#]/)[0] ?? "");

export const cleanLabel = (value: string) => value.replace(/[^\p{L}\p{N}\s.’'&+/-]/gu, " ").replace(/\s+/g, " ").trim();

/** Everything on the page that a visitor could press without any risk, best first. */
export function safeButtons(pageUrl: string, buttons: PageButton[], pressed: ReadonlySet<string>): PageButton[] {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch { return []; }
  const found: Array<PageButton & { rank: number }> = [];
  const labels = new Set<string>();
  for (const button of buttons.slice(0, 160)) {
    const label = cleanLabel(button.label);
    if (label.length < 3 || label.length > 40 || NEVER_PRESS.test(label) || ABOUT_ONLY.test(label)) continue;
    let rank = PRESS_ORDER.findIndex(rule => rule.test(label));
    const id = label.toLowerCase();
    if ((rank < 0 && !button.href) || labels.has(id) || pressed.has(id)) continue;
    // A label that types itself out is still the same button.
    if (id.length > 5 && [...pressed].some(old => old.length > 5 && (old.startsWith(id) || id.startsWith(old)))) continue;
    if (button.href) {
      try {
        const url = new URL(button.href, page);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search) continue;
        if (!sameProjectHost(url.hostname.replace(/^www\./, ""), page.hostname.replace(/^www\./, ""))) continue;
        if (NEVER_PRESS.test(url.pathname.replace(/[-_/]+/g, " ")) || LOGIN_PATH.test(url.pathname)) continue;
        // The logo leads back to the front page, which says nothing new either.
        if (url.pathname === "/" && url.hostname.replace(/^www\./, "") === page.hostname.replace(/^www\./, "")) continue;
        // A jump to another part of the same page shows nothing new.
        if (url.origin === page.origin && url.pathname === page.pathname) continue;
        if (pressed.has(url.origin + url.pathname)) continue;
        if (rank < 0 && isPlainLink(label, url.pathname)) rank = PRESS_ORDER.length;
      } catch { continue; }
    }
    if (rank < 0) continue;
    labels.add(id);
    found.push({ ...button, label, rank });
  }
  return found.sort((left, right) => left.rank - right.rank).slice(0, 12).map(({ rank: _rank, ...button }) => button);
}

const host = (names: string) => new RegExp("(?:^|\\.)(?:" + names + ")\\.[a-z]{2,8}$", "i");
/** Visitor statistics and error reports. They say nothing about a product. */
const ANALYTICS = host("google-analytics|googletagmanager|doubleclick|googlesyndication|facebook|segment|posthog|plausible|mixpanel|amplitude|hotjar|clarity|sentry|datadoghq|cloudflareinsights|vercel-insights|vercel-scripts|umami|usefathom|heapanalytics|fullstory|logrocket|bugsnag|newrelic|nr-data|tiktok|ads-twitter");
/** Chat bubbles, wallet windows, cookie notices and site builders. */
const FURNITURE = host("google|gstatic|intercom|intercomcdn|crisp|launchdarkly|statsig|walletconnect|web3modal|reown|privy|dynamicauth|hubspot|hs-scripts|cookiebot|onetrust|framer|framerusercontent|typekit|unsplash");

/** Anything that could carry a live number to the page. */
export function isAnyData(url: string): boolean {
  try {
    const parsed = new URL(url);
    return !ANALYTICS.test(parsed.hostname) && !/^\/(?:_vercel|cdn-cgi)\//i.test(parsed.pathname);
  } catch {
    return true;
  }
}

/** Data that the product itself asked for. */
export function isProductData(url: string, contentType: string, method = "GET"): boolean {
  try {
    const parsed = new URL(url);
    if (ANALYTICS.test(parsed.hostname) || FURNITURE.test(parsed.hostname) || parsed.searchParams.has("_rsc")) return false;
    if (/^\/(?:_next\/|_vercel\/|cdn-cgi\/|_nuxt\/|__)|\.(?:json|js|css|map|webmanifest)$/i.test(parsed.pathname)) return false;
    if (/\/(?:locales?|i18n|lang|translations?|manifest|telemetry|analytics|collect|events?|track|log|metrics|beacon|auth|session|csrf|config|flags?)(?:\/|$)/i.test(parsed.pathname)) return false;
    // AI replies and server actions often stream as plain text, but only ever after a POST.
    return /json|event-stream|ndjson|grpc|octet-stream|protobuf/i.test(contentType) || (method === "POST" && /text\/(?:plain|x-component)/i.test(contentType));
  } catch {
    return false;
  }
}

const TIME_WORDS = /\b(?:ago|sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|left|remaining|ends?|until|countdown|starts?|utc|gmt|[ap]m|elapsed|uptime|ping|latency|ms|fps|today|time|date|clock|version|loading|progress|step|slide|page)\b/i;
const valueOf = (text: string) => Number((text.match(/\d[\d,.]*/)?.[0] ?? "").replace(/,/g, ""));
const shapeOf = (text: string) => text.replace(/\d[\d,.]*/g, "#");

/**
 * Numbers that keep moving while the page receives nothing. Each sample is a full pass over
 * the page. Clocks, countdowns, slides and one-off count-up animations are left out.
 */
export function movingNumbers(samples: Array<{ at: number; numbers: PageNumber[] }>): PageNumber[] {
  if (samples.length < 4) return [];
  const last = samples.at(-1)!;
  return last.numbers.filter(row => {
    const trail = samples.map(sample => sample.numbers.find(other => other.key === row.key)?.text);
    if (trail.some(text => text === undefined || shapeOf(text) !== shapeOf(row.text))) return false;
    if (/[:/]/.test(row.text) || (row.text.match(/\d[\d,.]*/g) ?? []).length !== 1) return false;
    if (TIME_WORDS.test(row.text + " " + row.near)) return false;
    const values = trail.map(text => valueOf(text!));
    if (values.some(value => !Number.isFinite(value) || Math.abs(value) < 100)) return false;
    const moves = values.slice(1).map((value, index) => value - values[index]);
    // Still moving at the end, and in most of the samples, so it is no intro animation.
    if (moves.filter(move => move !== 0).length < Math.max(2, moves.length - 1) || moves.at(-1) === 0) return false;
    // One per second is a clock without a label.
    const rates = moves.map((move, index) => move / Math.max(0.2, (samples[index + 1].at - samples[index].at) / 1000));
    return !rates.every(rate => Math.abs(Math.abs(rate) - 1) < 0.35);
  }).slice(0, 3);
}

/** "1,284 agents online", short enough to quote and free of anything but words and numbers. */
export function quoteNumber(row: PageNumber): string {
  const text = /[a-z]{3}/i.test(row.text) ? row.text : row.text + " " + row.near;
  return text.replace(/[^\p{L}\p{N}\s.,%$+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 48).trim();
}
