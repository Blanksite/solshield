import type { BuildCheckReport, ClaimVsProofRow, GitHubForensicReport, ProductUsage } from "./types";
import { hasObservedChainDeployment, SERIAL_LAUNCH_COUNT, THIN_LIQUIDITY_USD } from "./evidence";
import { fillTemplate as fill } from "./plain-text";
import { sameProjectHost } from "./project-link";
import { answeredClick, PRODUCT_TRY_VERSION, projectAppAnswers, readProjectSite } from "./site-state";

/**
 * The three questions people actually ask before they buy a "tech" coin, answered in
 * plain words by fixed rules: does the tech work, is this its coin, can the coin hurt you.
 * They stay apart on purpose. Real code can sit next to a stranger's coin, and a coin
 * that can still be printed says nothing about the code.
 *
 * Every sentence here is a fixed English template. The interface translates it.
 */

export type AnswerTone = "good" | "warn" | "bad" | "none";

export interface PlainLine {
  text: string;
  url?: string;
}

export interface PlainPart {
  tone: AnswerTone;
  label: string;
  /** The first line is the reason. The rest is supporting evidence. */
  lines: PlainLine[];
}

/** Raise this when a rule changes, so saved results from the old rules are scanned again. */
export const PLAIN_ANSWER_VERSION = 5;

export interface PlainAnswer {
  version: number;
  /** One or two short sentences that can be read on their own. */
  lead: string[];
  tone: AnswerTone;
  tech: PlainPart;
  token: PlainPart;
  coin: PlainPart;
  /** What this check could not see. */
  open: string[];
  /** What would change the answer. */
  change: string[];
}

export const PLAIN_QUESTIONS = { tech: "Does the tech work?", token: "Is this its coin?", coin: "Can this coin hurt you?" } as const;

const STALE_DAYS = 120;
const LARGE_HOLDER_BASE = 5_000;

const pct = (value: number) => (Math.round(value * 10) / 10).toString();
const usd = (value: number) => "$" + Math.round(value).toLocaleString("en-US");

function day(value: string | null | undefined): string | null {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time)
    ? new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : null;
}

/** Rows about the coin or its name are answered by the other two questions. */
const isCoinRow = (row: ClaimVsProofRow) =>
  /^(?:EVM swap|Official |Freely tradable|Immutable |Solana Mint|Organic holder|Robinhood|Token risk|Fair launch|Revoked token|Domain registration)/i.test(row.claim);

type CodeQuality = "active" | "old" | "thin" | "missing" | "none";

function codeQuality(github: GitHubForensicReport | null | undefined, now: number): { quality: CodeQuality; line?: PlainLine } {
  if (!github) return { quality: "none" };
  if (!github.exists) return { quality: "missing", line: { text: fill("The code link {0} is broken or private.", github.fullName) } };
  const url = github.url;
  if (github.isFork) {
    return { quality: "thin", line: { url, text: fill("{0} is a copy of someone else’s project.", github.fullName) } };
  }
  if (github.topLevelFiles.length > 0 && !github.hasPackageManifest) {
    return { quality: "thin", line: { url, text: fill("{0} is public, but it holds no app that can be built.", github.fullName) } };
  }
  if (github.burstCommitRatio >= 0.85 && (github.ageDays ?? Infinity) <= 14) {
    return { quality: "thin", line: { url, text: fill("Almost all of {0} was uploaded in one go.", github.fullName) } };
  }
  const updated = day(github.updatedAt);
  const age = github.updatedAt ? (now - Date.parse(github.updatedAt)) / 86_400_000 : NaN;
  if (updated && age > STALE_DAYS) {
    return { quality: "old", line: { url, text: fill("{0} is public, but nobody has updated it since {1}.", github.fullName, updated) } };
  }
  if (!github.recentCommitCount) {
    return { quality: "thin", line: { url, text: fill("{0} is public, but we saw no recent work in it.", github.fullName) } };
  }
  return {
    quality: "active",
    line: {
      url,
      text: updated
        ? fill("{0} is public, with {1} stars. Last update: {2}.", github.fullName, github.stars.toLocaleString("en-US"), updated)
        : fill("{0} is public, with {1} stars.", github.fullName, github.stars.toLocaleString("en-US")),
    },
  };
}

/** Below these numbers, robots and mirrors alone could explain the count. */
const REAL_WEEKLY_DOWNLOADS = 1_000;
const REAL_APP_DOWNLOADS = 500;
const REAL_DAILY_PROGRAM_CALLS = 20;

/** What people did with the project's work, from public counters. */
function readUsage(usage: ProductUsage | undefined): { used: boolean; lines: PlainLine[] } {
  const lines: PlainLine[] = [];
  let used = false;
  const whole = (value: number) => value.toLocaleString("en-US");
  const program = usage?.program;
  if (program && program.dayCount >= REAL_DAILY_PROGRAM_CALLS) {
    used = true;
    lines.push({ url: program.url, text: fill("Its Solana program was used {0} times in the last day.", whole(program.dayCount) + (program.capped ? "+" : "")) });
  } else if (program) {
    lines.push({ url: program.url, text: fill("Its Solana program was last used on {0}.", day(program.lastUsedAt) ?? "") });
  }
  const code = usage?.package;
  if (code && (code.period === "week" ? code.downloads : code.downloads / 13) >= REAL_WEEKLY_DOWNLOADS) {
    used = true;
    lines.push({ url: code.url, text: fill(code.period === "week"
      ? "Developers downloaded its code package {0} {1} times last week."
      : "Developers downloaded its code package {0} {1} times in the last 90 days.", code.name, whole(code.downloads)) });
  }
  if (usage?.app && usage.app.downloads >= REAL_APP_DOWNLOADS) {
    used = true;
    lines.push({ url: usage.app.url, text: fill("Its app was downloaded {0} times from GitHub.", whole(usage.app.downloads)) });
  }
  return { used, lines };
}

function readTech(report: BuildCheckReport, now: number) {
  const site = readProjectSite(report.browser, report.domain);
  const siteUrl = site.host ? "https://" + site.host : undefined;
  const code = codeQuality(report.github, now);
  const lines: PlainLine[] = [];
  const open: string[] = [];
  const change: string[] = [];

  const issued = report.chain?.tokenReport?.verifiedAsset;
  const falseClaim = report.claimsVsProof?.find(row => row.status === "CONTRADICTED" && row.evidence.trim() && !isCoinRow(row));
  const deposit = report.stakingUsage?.status === "observed" && report.stakingUsage.receipt;
  const runtime = projectAppAnswers(report.browser, site.host) ||
    Boolean(report.claimsVsProof?.some(row => row.status === "VERIFIED" && row.claim === "Observed project API responses"));
  const click = answeredClick(report.browser, site.host);
  // A full visit that confirmed nothing outweighs the first look, where any data on the page was enough.
  const doubted = report.productTry?.version === PRODUCT_TRY_VERSION && ["quiet", "reacts", "wall", "same-answer"].includes(report.productTry.verdict) &&
    !(report.productTry.verdict === "quiet" && report.productTry.chatError);
  const usable = site.state === "live" || site.state === "login";
  const trial = report.productTry?.version === PRODUCT_TRY_VERSION ? report.productTry : undefined;
  // A result that the page made by itself could be prepared, so it only counts next to public code.
  const reacted = trial?.verdict === "reacts";
  const worked = trial?.verdict === "works" || trial?.verdict === "runs" || (reacted && code.quality === "active");
  const usage = readUsage(report.usage);

  if (deposit) {
    lines.push({ text: "A real deposit into the product is on the blockchain.", url: "https://solscan.io/tx/" + encodeURIComponent(report.stakingUsage!.receipt!.signature) });
  }
  if ((worked || reacted) && trial?.proof) lines.push({ text: trial.proof, url: siteUrl });
  else if (usable && click) lines.push({ text: fill("We pressed “{0}” on {1} and it answered.", click, site.host!), url: siteUrl });
  else if (usable && runtime) lines.push({ text: fill("{0} loads live data from its own server.", site.host!), url: siteUrl });
  if (trial?.madeUp) lines.push({ text: trial.madeUp, url: siteUrl });
  if (code.line) lines.push(code.line);
  lines.push(...usage.lines);
  const via = report.github?.foundVia;
  if (via && report.github?.exists) {
    lines.push({ text: fill("We found this code through @{0}, the X account linked to the coin.", via), url: "https://x.com/" + encodeURIComponent(via) });
  }

  const siteLine: PlainLine | null = !site.host ? null
    : site.state === "parked" ? { text: fill("{0} now shows a page that sells the domain. The project’s website is gone.", site.host) }
    : site.state === "error" ? { text: site.status
        ? fill("{0} answers with an error page ({1}).", site.host, site.status)
        : fill("{0} did not open.", site.host) }
    : site.state === "blocked" ? { text: fill("{0} blocked our browser, so we could not try the product.", site.host), url: siteUrl }
    : site.state === "login" ? { text: fill("{0} asks visitors to sign in, so we could not try the product.", site.host), url: siteUrl }
    : site.state === "unbuilt" ? { text: fill("{0} still shows “coming soon” or sample text.", site.host), url: siteUrl }
    : site.state === "none" && (site.tried || code.quality === "none") ? { text: fill("We could not open {0}.", site.host) }
    : null;

  const wallLine: PlainLine | null = trial?.verdict !== "wall" ? null : { url: siteUrl, text: trial.wall === "wallet"
    ? fill("{0} asks for a wallet before it shows the product.", site.host ?? trial.host)
    : fill("{0} asks visitors to sign in, so we could not try the product.", site.host ?? trial.host) };

  const chatFault = trial?.chatError && !worked ? fill("The chat on {0} showed our browser an error, so we could not test its answers.", site.host ?? trial.host) : null;

  let part: PlainPart;
  let lead: string;
  if (falseClaim) {
    part = { tone: "bad", label: "A claim is false", lines: [{ text: falseClaim.evidence, url: falseClaim.source?.url }, ...lines] };
    lead = "The project claims something that is not true.";
    change.push("The project correcting that claim, or proof that it holds.");
  } else if (trial?.verdict === "same-answer") {
    part = { tone: "warn", label: "Same answer every time", lines: [{ text: trial.proof!, url: siteUrl }, ...lines] };
    lead = "Its AI gives the same answer to different questions.";
    change.push("An AI that really answers our questions.");
  } else if (deposit || worked || (usable && !doubted && (click || runtime))) {
    const both = code.quality === "active";
    part = { tone: "good", label: both ? "Real and running" : "Running", lines };
    lead = both ? "The product runs and its code is active." : "The product runs.";
    if (site.state === "login" && siteLine && !worked) open.push(siteLine.text);
    if (chatFault) open.push(chatFault);
  } else if (code.quality === "active") {
    const gone = site.state === "parked" || site.state === "error";
    part = { tone: gone ? "warn" : "good", label: gone ? "Code, but no website" : usage.used ? "Real and used" : "Real code", lines: [...(gone && siteLine ? [siteLine] : []), ...lines] };
    lead = gone ? "The project’s website is gone, but its code is real." : usage.used ? "The code is real, and people use it." : "The code is real and active.";
    if (gone) change.push("A project website that works again.");
    else if (wallLine ?? siteLine) open.push((wallLine ?? siteLine)!.text);
    else if (trial?.verdict === "quiet") open.push(fill("We used {0} like a visitor for {1} seconds and could not confirm that it works.", site.host ?? trial.host, Math.round(trial.elapsedMs / 1000)));
    else open.push("We did not see the finished product run.");
  } else if (issued && code.quality === "none") {
    const holders = report.chain?.deep?.holders?.totalHolders ?? 0;
    part = { tone: "good", label: "The coin is the product", lines: [
      { text: fill("{0} is the product here, and {1} issues it.", issued.symbol, issued.issuer), url: issued.officialDomain ? "https://" + issued.officialDomain : undefined },
      ...(holders >= LARGE_HOLDER_BASE ? [{ text: fill("{0} wallets hold it.", holders.toLocaleString("en-US")) }] : []),
    ] };
    lead = "The coin itself is the product.";
  } else if (site.state === "parked" || site.state === "error") {
    part = { tone: "bad", label: "Website is gone", lines: [siteLine!, ...lines] };
    lead = "The project’s website is gone.";
    change.push("A project website that works again.");
  } else if (code.quality === "old") {
    part = { tone: "warn", label: "Old code", lines };
    lead = "The code is real, but nobody works on it anymore.";
    change.push("New work in the public code.");
  } else if (code.quality === "thin" || code.quality === "missing") {
    part = { tone: "warn", label: "Weak code", lines: [...lines, ...(siteLine ? [siteLine] : [])] };
    lead = "There is little sign of a real product.";
    change.push("Original public code, or a product that runs in front of us.");
  } else if (site.state === "unbuilt") {
    part = { tone: "warn", label: "Not built yet", lines: [siteLine!] };
    lead = "The product is not built yet.";
    change.push("Original public code, or a product that runs in front of us.");
  } else if (trial?.madeUp) {
    part = { tone: "warn", label: "Numbers are not live", lines };
    lead = "The moving numbers on its website are not live.";
    change.push("Original public code, or a product that runs in front of us.");
  } else if (wallLine || site.state === "login" || site.state === "blocked") {
    part = { tone: "none", label: trial?.wall === "wallet" ? "Needs a wallet" : wallLine || site.state === "login" ? "Behind a login" : "Could not try it", lines: [(wallLine ?? siteLine)!] };
    lead = "We could not try the product.";
    change.push("Public code, or a demo that works without signing in.");
  } else if (site.state === "live" && chatFault && trial?.verdict === "quiet") {
    part = { tone: "none", label: "Could not try it", lines: [{ text: chatFault, url: siteUrl }] };
    lead = "We could not try the product.";
    change.push("A product that answers our browser, or public code.");
  } else if (site.state === "live" && reacted) {
    part = { tone: "warn", label: "Only a website", lines: [...lines, { text: "No data came from outside the page, and we found no public code. We cannot tell whether that result is real." }] };
    lead = "There is a website, but no proof that a product works.";
    change.push("Original public code, or a product that runs in front of us.");
  } else if (site.state === "live") {
    part = { tone: "warn", label: "Only a website", lines: [{
      text: trial?.verdict === "quiet"
        ? fill("We used {0} like a visitor for {1} seconds and could not confirm that it works. We found no public code either.", site.host!, Math.round(trial.elapsedMs / 1000))
        : fill("{0} opens, but we found no public code and saw no product run.", site.host!),
      url: siteUrl }] };
    lead = "There is a website, but no proof that a product works.";
    change.push("Original public code, or a product that runs in front of us.");
  } else if (site.host) {
    // Our attempt failed. That says nothing about the product.
    part = { tone: "none", label: "Could not open it", lines: [siteLine ?? { text: fill("We could not open {0}.", site.host) }] };
    lead = "We could not open the project’s website this time.";
    change.push("Public code, or a demo that works without signing in.");
  } else {
    part = { tone: "none", label: "Nothing to check", lines: [siteLine ?? { text: "This coin links to no website and no public code." }] };
    lead = "There is no product to check.";
    change.push("A project website or public code that we can open.");
  }

  if (site.host && usable && !site.ran) open.push("Our browser was offline, so we read the website without running it.");
  if (usable) open.push("We never connect a wallet, sign in or pay, so those steps are not tested.");
  return { part, lead, open, change };
}

function readToken(report: BuildCheckReport) {
  const chain = report.chain;
  const identity = (report.robinhood ?? chain?.robinhood)?.status;
  const change: string[] = [];
  if (!chain || !hasObservedChainDeployment(chain)) {
    return { part: { tone: "none", label: "No coin checked", lines: [{ text: "Paste the coin’s address to check this part." }] } as PlainPart, lead: null, change };
  }
  if (identity === "IMPOSTOR_ALERT" || identity === "TICKER_CLONE_WARNING") {
    return { part: { tone: "bad", label: "A copy", lines: [{ text: "This coin uses a name that belongs to someone else." }] } as PlainPart, lead: "This coin copies someone else’s name.", change };
  }
  const asset = chain.tokenReport?.verifiedAsset;
  if (asset) {
    return { part: { tone: "good", label: "Official", lines: [{ text: fill("This is the recognized {0} from {1}.", asset.symbol, asset.issuer) }] } as PlainPart, lead: "This is the official coin.", change };
  }

  const link = report.projectLink;
  const listed = chain.deep?.metadata.jupiterVerified === true;
  const listedLine: PlainLine = { text: "Jupiter lists this address as a verified coin.", url: "https://jup.ag/tokens/" + encodeURIComponent(chain.mintAddress) };
  const site = report.domain?.hostname.replace(/^www\./, "") ?? null;
  const repo = report.github?.exists ? report.github.fullName : null;
  // A listing for another website says nothing about this project.
  const listing = chain.listing && (!site || sameProjectHost(chain.listing.site, site)) ? chain.listing : null;
  const knownLines: PlainLine[] = [
    ...(listing && (site || listing.name) ? [{ text: site ? fill("CoinGecko lists this exact address for {0}.", site) : fill("CoinGecko lists this exact address as {0}.", listing.name), url: listing.url }] : []),
    ...(listed ? [listedLine] : []),
  ];
  if (link && (link.website === "confirmed" || link.repository === "confirmed")) {
    const owner = link.website === "confirmed" && site ? site : repo ?? site ?? "";
    const lines: PlainLine[] = [{ text: fill("{0} shows this exact coin address.", owner), url: link.sourceUrl ?? (link.website === "confirmed" && site ? "https://" + site : undefined) }, ...knownLines];
    if (link.repository === "unconfirmed" && repo) lines.push({ text: fill("The code itself ({0}) does not mention the coin.", repo) });
    return { part: { tone: "good", label: "Yes", lines } as PlainPart, lead: "The project itself points to this coin.", change };
  }
  const missing = [link?.website === "unconfirmed" ? site : null, link?.repository === "unconfirmed" ? repo : null].filter((name): name is string => Boolean(name));
  const missingLine: PlainLine | null = missing.length ? { text: fill("We did not find this coin address on {0}. Anyone can attach a website or code to a new coin.", missing.join(", ")) } : null;
  if (knownLines.length) {
    return { part: { tone: "good", label: "Likely", lines: [...knownLines, ...(missingLine ? [missingLine] : [])] } as PlainPart, lead: null, change: ["The project showing this coin address on its own website."] };
  }
  if (missingLine) {
    return { part: { tone: "warn", label: "Not proven", lines: [missingLine] } as PlainPart, lead: "We found no proof that this coin belongs to the project.", change: ["The project showing this coin address on its own website."] };
  }
  return { part: { tone: "none", label: "No project linked", lines: [{ text: "There is no website or code to compare it with." }] } as PlainPart, lead: null, change };
}

function readCoin(report: BuildCheckReport) {
  const chain = report.chain;
  const open: string[] = [];
  const change: string[] = [];
  if (!chain || !hasObservedChainDeployment(chain)) {
    return { part: { tone: "none", label: "No coin checked", lines: [{ text: "Paste the coin’s address to check this part." }] } as PlainPart, lead: null, open, change };
  }
  const token = chain.tokenReport;
  const evm = chain.evmSecurity;
  const official = Boolean(token?.verifiedAsset);
  const codes = new Set((token?.flags ?? []).map(flag => flag.code as string));
  const danger: string[] = [];
  const care: string[] = [];

  if (evm?.honeypotStatus === "HONEYPOT") danger.push("In our test, this coin could be bought but not sold.");
  if (codes.has("TOKEN_2022_PERMANENT_DELEGATE")) (official ? care : danger).push("Someone can take this coin out of any wallet.");
  if (codes.has("TOKEN_2022_NON_TRANSFERABLE")) danger.push("This coin cannot be sent or sold.");
  if (codes.has("TOKEN_2022_DEFAULT_FROZEN")) danger.push("New wallets start frozen and need approval before they can sell.");
  if (codes.has("TOKEN_2022_PAUSABLE")) (official ? care : danger).push("Someone can stop everyone from sending or selling.");
  if (codes.has("TOKEN_2022_TRANSFER_HOOK")) care.push("An outside program runs on every transfer and can block it.");
  if (codes.has("TOKEN_2022_TRANSFER_HOOK_LATER") && !official) care.push("Someone can add a program later that blocks transfers.");
  if (evm?.verdict === "CRITICAL" && !danger.length) danger.push("The contract gives its owner powers that can be used against holders.");
  const sellTax = evm?.sellTaxPct ?? null;
  if (sellTax !== null && sellTax >= 10) (sellTax >= 50 ? danger : care).push(fill("Selling costs {0}% in tax.", pct(sellTax)));
  if (!official) {
    if (codes.has("MINT_AUTHORITY_ACTIVE") || token?.mintAuthority) {
      care.push("Someone can still create new coins, which makes yours worth less.");
      change.push("Giving up the right to create new coins.");
    }
    if (evm?.capabilities?.mintable && evm.ownerAddress && evm.ownershipRenounced === false) {
      // A person can create coins at will. A contract follows its own rules, which we did not read.
      if (evm.ownerIsContract) open.push("A contract can still create new coins. We did not check its rules.");
      else {
        care.push("Someone can still create new coins, which makes yours worth less.");
        change.push("Giving up the right to create new coins.");
      }
    }
    if (codes.has("FREEZE_AUTHORITY_ACTIVE") || token?.freezeAuthority) {
      care.push("Someone can still freeze your coins.");
      change.push("Giving up the right to freeze coins.");
    }
    if (codes.has("TOKEN_2022_TRANSFER_FEE")) care.push("Every transfer costs a fee.");

    const values = [chain.deep?.market?.liquidityUsd, chain.dexPair?.liquidityUsd].filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
    const liquidity = values.length ? Math.max(...values) : null;
    if (liquidity === null || liquidity === 0) {
      if (chain.deep) care.push("We found no market where this coin can be sold.");
    } else if (liquidity < THIN_LIQUIDITY_USD * 4) {
      // Name the figure the page shows above the answer. Sources count a pool's two sides differently.
      care.push(fill("Only {0} is there to sell into, so one sale can crash the price.", usd(chain.deep?.market?.liquidityUsd || liquidity)));
      change.push("More money in the market to sell into.");
    }

    const holders = chain.deep?.holders;
    const dev = holders?.distribution.devPct ?? 0;
    const controller = holders?.distribution.controllerPct ?? 0;
    const insiders = holders?.distribution.insidersPct ?? 0;
    if (holders?.verdict === "RIGGED") danger.push("A few linked wallets hold enough to crash the price.");
    if (dev >= 5) care.push(fill("The creator still holds {0}% of the coins.", pct(dev)));
    if (controller >= 5 && (holders?.totalHolders ?? 0) < LARGE_HOLDER_BASE) care.push(fill("The contract that controls this coin holds {0}% of the coins.", pct(controller)));
    if (insiders >= 10) care.push(fill("Wallets that look linked hold {0}% of the coins.", pct(insiders)));
    const launched = chain.deep?.devHistory?.coinsLaunchedCount ?? 0;
    if (launched >= SERIAL_LAUNCH_COUNT) care.push(fill("The wallet that made it has launched {0} coins.", launched));
    const top5 = token?.holderSnapshot?.walletTop5Pct ?? null;
    if (top5 !== null && top5 >= 50 && (holders?.totalHolders ?? 0) < LARGE_HOLDER_BASE) care.push(fill("The five biggest wallets hold {0}% of the coins.", pct(top5)));
    if (!holders) open.push("We could not read who holds this coin.");
  }

  const lines = [...danger, ...care].map(text => ({ text }));
  if (danger.length) {
    return { part: { tone: "bad", label: "Yes, it can", lines } as PlainPart, lead: "The coin itself is dangerous.", open, change };
  }
  if (care.length) {
    return { part: { tone: "warn", label: "Be careful", lines } as PlainPart, lead: "Be careful with the coin.", open, change };
  }
  if (official) {
    return { part: { tone: "good", label: "No warning signs", lines: [{ text: "Its issuer can create and freeze coins. That is normal for this kind of coin." }] } as PlainPart, lead: null, open, change };
  }
  const clean = token && !token.mintAuthority && !token.freezeAuthority && !evm;
  return {
    part: {
      tone: "good", label: "No warning signs",
      lines: [{ text: clean ? "Nobody can create new coins or freeze yours, and no wallet stood out." : "We found no warning signs in what we could read." }],
    } as PlainPart,
    lead: null, open, change,
  };
}

const unique = (rows: string[], max: number) => [...new Set(rows)].slice(0, max);

export function buildPlainAnswer(report: BuildCheckReport): PlainAnswer {
  const checkedAt = Date.parse(report.createdAt);
  const tech = readTech(report, Number.isFinite(checkedAt) ? checkedAt : Date.now());
  const token = readToken(report);
  const coin = readCoin(report);

  // The warning that matters most speaks. A coin that can trap you beats every other doubt.
  const caveat = coin.part.tone === "bad" ? coin.lead
    : token.part.tone === "bad" || token.part.tone === "warn" ? token.lead
    : coin.part.tone === "warn" ? coin.lead
    : token.lead;
  const tones = [tech.part.tone, token.part.tone, coin.part.tone];
  const tone: AnswerTone = tones.includes("bad") ? "bad" : tones.includes("warn") ? "warn" : tech.part.tone === "good" ? "good" : "none";

  const lineLimit = (part: PlainPart): PlainPart => ({ ...part, lines: part.lines.slice(0, 4).map(line => line.url ? line : { text: line.text }) });
  return {
    version: PLAIN_ANSWER_VERSION,
    lead: [tech.lead, caveat].filter((text): text is string => Boolean(text)),
    tone,
    tech: lineLimit(tech.part),
    token: lineLimit(token.part),
    coin: lineLimit(coin.part),
    open: unique([...tech.open, ...coin.open], 3),
    change: unique([...tech.change, ...token.change, ...coin.change], 4),
  };
}

/** Reports saved before this existed are read with the same rules. */
export const plainAnswerOf = (report: BuildCheckReport): PlainAnswer => report.plain ?? buildPlainAnswer(report);

export function plainAnswerSummary(answer: PlainAnswer): string {
  return answer.lead.join(" ");
}

/** The text people paste on X: three answers, one reason, one link. */
export function plainAnswerShareText(answer: PlainAnswer, name: string | null, url: string): string {
  const worst = [answer.coin, answer.token, answer.tech].find(part => part.tone === "bad") ??
    [answer.token, answer.coin, answer.tech].find(part => part.tone === "warn");
  return [
    (name ? name + ": " : "") + plainAnswerSummary(answer),
    "",
    PLAIN_QUESTIONS.tech + " " + answer.tech.label,
    PLAIN_QUESTIONS.token + " " + answer.token.label,
    PLAIN_QUESTIONS.coin + " " + answer.coin.label,
    ...(worst ? ["", worst.lines[0].text] : []),
    "",
    url,
  ].join("\n");
}
