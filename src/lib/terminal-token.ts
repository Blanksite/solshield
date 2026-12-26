import { count, label, record, type Line, type Verdict } from "./terminal-text";

export const TOKEN_SIGNS = ["unsellable", "exploited", "take", "freeze", "pause", "code", "fee", "change", "mint", "holders"] as const;
export type TokenSign = typeof TOKEN_SIGNS[number];

export interface CoinFacts {
  kind: "token";
  network: string;
  name: string | null;
  symbol: string | null;
  /** The real coin of a known issuer, matched by address and never by name. */
  official: string | null;
  /** A well-known coin whose name this token uses without being it. */
  copyOf: string | null;
  signs: TokenSign[];
  /** What is taken from every trade, in percent. */
  taxPct: number | null;
  /** How much the five largest wallets hold, in percent. */
  topPct: number | null;
  sellTested: boolean;
  /** Null when the market couldn't be looked up. */
  traded: boolean | null;
  liquidityUsd: number | null;
  marketDays: number | null;
}

/** Names that fake tokens borrow most. */
const REAL_COINS = new Set(["USDC", "USDT", "DAI", "ETH", "WETH", "BTC", "WBTC", "SOL", "WSOL", "BNB", "WBNB"]);

/** "USD₮" and "USDТ" with a Cyrillic letter are meant to read as USDT. */
export function borrowedCoin(symbol: string | null): string | null {
  const plain = (symbol ?? "").toUpperCase().replace(/₮|Т/g, "T").replace(/С/g, "C").replace(/О|0/g, "O").replace(/Н/g, "H").replace(/Е/g, "E").replace(/В/g, "B").replace(/[^A-Z]/g, "");
  return REAL_COINS.has(plain) ? plain : null;
}

const money = (value: number) => "$" + Math.round(value).toLocaleString("en-US");
const SIGN_LINES: Record<Exclude<TokenSign, "holders">, Line> = {
  unsellable: ["People who buy it can’t sell it again."],
  exploited: ["Its contract was hacked or has a known flaw."],
  take: ["Its maker can take it back out of your wallet."],
  freeze: ["Its maker can block your wallet, so you can’t sell it."],
  pause: ["Its maker can stop everyone from trading it."],
  code: ["It runs extra code every time it moves, which can block a sale."],
  fee: ["Its maker can raise the fee on every trade."],
  change: ["Its maker can change how it works later."],
  mint: ["Its maker can create more of it at any time, which makes yours worth less."],
};
const NEW_DAYS = 7, SMALL_POOL = 10_000;

export function tokenVerdict(facts: CoinFacts): Verdict {
  const title = facts.name ?? facts.symbol;
  const points: Line[] = title ? [["The token calls itself {0}, on {1}.", facts.name && facts.symbol && facts.name !== facts.symbol ? `${facts.name} (${facts.symbol})` : title, facts.network]] : [];
  const has = (sign: TokenSign) => facts.signs.includes(sign);
  const price: Line = ["We look for traps, not at the price. It can still lose all its value."];
  if (facts.official) return {
    level: "clear", title: ["This is the real {0}", facts.official],
    points: [...(has("freeze") || has("mint") || has("pause") ? [["The company behind it can block wallets or create more. That’s normal for this coin."] as Line] : []), ["Fake versions use the same name, so always compare the address."]],
  };

  const signs = TOKEN_SIGNS.filter((sign): sign is keyof typeof SIGN_LINES => sign !== "holders" && has(sign)).map(sign => SIGN_LINES[sign]);
  if (facts.taxPct !== null && facts.taxPct >= 5) signs.unshift(["{0}% is taken every time it’s traded.", facts.taxPct]);
  if (has("holders") && facts.topPct !== null) signs.push(["The five largest wallets hold {0}% of it. If they sell, the price falls hard.", facts.topPct]);
  if (facts.traded === false) signs.push(["We found no place where it’s traded, so you may not be able to sell it."]);
  if (facts.liquidityUsd !== null && facts.liquidityUsd < SMALL_POOL) signs.push(["Only about {0} is available to trade against, so selling can be hard.", money(facts.liquidityUsd)]);
  if (facts.marketDays !== null && facts.marketDays < NEW_DAYS) signs.push(facts.marketDays < 2 ? ["The oldest market we found for it is less than two days old. Most scam tokens are new."] : ["The oldest market we found for it is {0} days old. Most scam tokens are new.", facts.marketDays]);

  if (facts.copyOf) points.push(["It uses the name {0}, but it isn’t the real {0}.", facts.copyOf]);
  if (facts.copyOf || has("unsellable") || has("exploited") || (facts.taxPct ?? 0) >= 50) return { level: "danger", title: ["This token looks like a trap"], points: [...points, ...signs, ["Don’t buy it, and don’t approve anything for it."]] };
  if (signs.length) return { level: "look", title: ["Know this before you buy"], points: [...points, ...signs, price] };
  const unknown: Line[] = [...(facts.sellTested ? [] : [["We couldn’t test whether it can be sold again."] as Line]), ...(facts.traded === null ? [["We couldn’t look up where it’s traded."] as Line] : [])];
  return unknown.length ? { level: "unfinished", title: ["We couldn’t finish this check"], points: [...points, ...unknown, price] }
    : { level: "clear", title: ["We found no trap in this token"], points: [...points, price] };
}

const percent = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value * 10) / 10)) : null;

export function cleanCoin(raw: Record<string, unknown>): CoinFacts {
  return {
    kind: "token", network: label(raw.network, 48) ?? "unknown network", name: label(raw.name), symbol: label(raw.symbol, 14),
    official: label(raw.official), copyOf: label(raw.copyOf, 14), signs: TOKEN_SIGNS.filter(sign => Array.isArray(raw.signs) && raw.signs.includes(sign)),
    taxPct: percent(raw.taxPct), topPct: percent(raw.topPct), sellTested: raw.sellTested === true, traded: typeof raw.traded === "boolean" ? raw.traded : null,
    liquidityUsd: typeof raw.liquidityUsd === "number" && raw.liquidityUsd >= 0 && Number.isFinite(raw.liquidityUsd) ? Math.round(raw.liquidityUsd) : null,
    marketDays: typeof raw.marketDays === "number" ? count(raw.marketDays) : null,
  };
}
