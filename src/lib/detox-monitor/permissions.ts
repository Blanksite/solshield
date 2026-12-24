import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { COMPROMISED_PROBE_TOKENS } from "../compromised-spenders";
import { ERC20_UNLIMITED_THRESHOLD, PERMIT2_UNLIMITED_THRESHOLD, fetchLiveEvmSnapshot } from "../evm-detox";
import { EVM_CHAINS, type EvmChainKey, evmRpcCall, isValidEvmAddress, padAddress32, PERMIT2_SINGLETON } from "../evm-security";
import { finalizedMainnetRpc } from "../rings-receipt";
import { fetchDasTokenAccounts, resolveDasRpcUrl } from "../solana-token-lookup";
import { formatShortAddress, validateSolanaMintAddress } from "../token-config";
import { getVerifiedCanonicalAsset } from "../token-scanner";
import { U64_UNLIMITED_THRESHOLD } from "../wallet-detox";
import type { MonitorPermission as Permission } from "./changes";
import type { ReminderPreferences } from "./preferences";

type WatchTarget = {network: string; address: string; reminder?: ReminderPreferences};
const programs = [TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()];
const unreadable = () => new Error("Could not confirm wallet permissions. Please retry.");
const solAddress = (s: unknown): s is string => typeof s === "string" && !!s && validateSolanaMintAddress(s) === s;
const io = {sol: finalizedMainnetRpc, evm: evmRpcCall, evmSnapshot: fetchLiveEvmSnapshot};

export function normalizeWatchTarget(network: string, address: string): WatchTarget {
  network = typeof network === "string" ? network.toLowerCase().trim() : "";
  address = typeof address === "string" ? address.trim() : "";
  if (network === "solana" && solAddress(address)) return {network, address};
  if (Object.hasOwn(EVM_CHAINS, network) && isValidEvmAddress(address)) return {network, address: address.toLowerCase()};
  throw new Error("Invalid address or unsupported wallet network.");
}

type ParsedAccount = {owner?: string; data?: {parsed?: {type?: string; info?: {
  owner?: string; mint?: string; delegate?: string;
  delegatedAmount?: {amount?: string; decimals?: number}; tokenAmount?: {decimals?: number};
}}}};

function validDecimals(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 36;
}

function solPermission(account: ParsedAccount, address: string, expectedOwner: string): Permission | null {
  const parsed = account?.data?.parsed, info = parsed?.info;
  if (!programs.includes(account?.owner ?? "")) return null;
  if (parsed?.type === "mint" || parsed?.type === "multisig") return null;
  if (parsed?.type !== "account" || !info || !solAddress(info.owner) || !solAddress(info.mint)) throw unreadable();
  if (info.owner !== expectedOwner || info.delegate == null) return null;
  if (!solAddress(info.delegate) || typeof info.delegatedAmount?.amount !== "string" ||
      !/^(0|[1-9]\d{0,19})$/.test(info.delegatedAmount.amount)) throw unreadable();
  const amount = BigInt(info.delegatedAmount.amount);
  if (amount >= 1n << 64n) throw unreadable();
  if (amount === 0n) return null;
  const decimals = info.delegatedAmount.decimals ?? info.tokenAmount?.decimals;
  const consistent = info.tokenAmount?.decimals === undefined || info.tokenAmount.decimals === decimals;
  const token = getVerifiedCanonicalAsset(info.mint)?.symbol || formatShortAddress(info.mint);
  return {key: ["spl", account.owner, address, info.mint, info.delegate].join(":"),
    label: `${token} · delegate ${formatShortAddress(info.delegate)}`,
    amount: amount.toString(), unlimited: amount >= U64_UNLIMITED_THRESHOLD,
    ...(consistent && validDecimals(decimals) && {decimals})};
}

function solAccount({key}: Permission) {
  const [kind, program, account, mint, delegate, extra] = key.split(":");
  if (extra !== undefined || kind !== "spl" || !programs.includes(program) || ![account, mint, delegate].every(solAddress)) throw unreadable();
  return account;
}

async function solBaseline(owner: string, previous: readonly Permission[], services: typeof io) {
  const missing = new Set(previous.map(solAccount));
  const seen = new Set<string>();
  const batches = await Promise.all(programs.map(async program => {
    const response = await services.sol("getTokenAccountsByOwner", [owner, {programId: program}, {encoding: "jsonParsed", commitment: "finalized"}]);
    if (response?.error || !Array.isArray(response?.result?.value)) return null;
    const found: Permission[] = [];
    for (const row of response.result.value) {
      const parsed = row?.account?.data?.parsed;
      if (!solAddress(row?.pubkey) || seen.has(row.pubkey) || row?.account?.owner !== program ||
          parsed?.type !== "account" || parsed.info?.owner !== owner) throw unreadable();
      seen.add(row.pubkey);
      const active = solPermission(row.account, row.pubkey, owner);
      if (active) found.push(active);
    }
    return found;
  }));
  if (batches.includes(null)) {
    // Some RPCs disable account scans. DAS is a single page, so a full page may be incomplete.
    const dasUrl = resolveDasRpcUrl(), limit = 1000;
    const dasAccounts = dasUrl ? await fetchDasTokenAccounts({rpcUrl: dasUrl, owner, limit}) : null;
    if (!dasAccounts || dasAccounts.length >= limit) throw unreadable();
    for (const item of dasAccounts) {
      if (!solAddress(item?.address)) throw unreadable();
      missing.add(item.address);
    }
  }
  // A token account can have only one delegate. A freshly observed replacement supersedes the saved one.
  const found = batches.flatMap(batch => batch ?? []);
  for (const account of seen) missing.delete(account);
  return [...found, ...await readSolAccounts(owner, [...missing], services)];
}

async function readSolAccounts(owner: string, accounts: readonly string[], services: typeof io) {
  const output: Permission[] = [];
  for (let i = 0; i < accounts.length; i += 100) {
    const addresses = accounts.slice(i, i + 100);
    const response = await services.sol("getMultipleAccounts", [addresses, {encoding: "jsonParsed", commitment: "finalized"}]);
    const rows = response?.result?.value;
    if (response?.error || !Array.isArray(rows) || rows.length !== addresses.length) throw unreadable();
    for (let ix = 0; ix < rows.length; ix++) {
      if (rows[ix] === null) continue; // Closed account on this chain.
      if (!solAddress(rows[ix]?.owner)) throw unreadable();
      const active = solPermission(rows[ix], addresses[ix], owner);
      if (active) output.push(active);
    }
  }
  return output;
}

function symbolOrAddress(symbol: string | null | undefined, token: string) {
  return symbol && /^[a-zA-Z0-9_.-]{1,16}$/.test(symbol) ? symbol : formatShortAddress(token);
}

export async function snapshotPermissions(target: WatchTarget, services = io): Promise<Permission[]> {
  const active = await scanChanges(target, [], services);
  return target.reminder?.scope === "unlimited" ? active.filter(p => p.unlimited) : active;
}

/** Refresh all permissions independently of the one-shot reminder's scope. */
export async function scanChanges(target: WatchTarget, previous: readonly Permission[], services = io): Promise<Permission[]> {
  const {network, address} = normalizeWatchTarget(target.network, target.address);
  if (network === "solana") return solBaseline(address, previous, services);
  const endpoint = await validatedEvmEndpoint(network as EvmChainKey, services);
  const snapshot = await services.evmSnapshot(address, network as EvmChainKey, {verifiedRpcUrls: [endpoint]});
  if (!snapshot.discoveryReady || !Number.isSafeInteger(snapshot.blockNumber) || snapshot.blockNumber <= 0) throw unreadable();
  // A saved pair may have aged out of the bounded event window. Verify the union at one block.
  const candidates = new Map(previous.map(p => [p.key, p]));
  for (const item of snapshot.allowances) {
    if (!isValidEvmAddress(item.tokenAddress) || !isValidEvmAddress(item.spenderAddress)) throw unreadable();
    const token = item.tokenAddress.trim().toLowerCase(), spender = item.spenderAddress.trim().toLowerCase();
    const key = [item.kind, token, spender].join(":");
    candidates.set(key, {key,
      label: `${symbolOrAddress(item.symbol, token)} · ${item.kind === "permit2" ? "Permit2" : "ERC-20"} · ${formatShortAddress(spender)}`});
  }
  return readEvmPermissions(address, endpoint, [...candidates.values()], services, Date.now(), snapshot.blockNumber);
}

async function validatedEvmEndpoint(network: EvmChainKey, services: typeof io) {
  const chain = EVM_CHAINS[network];
  for (const endpoint of chain.rpcUrls) {
    const id = await services.evm<string>([endpoint], "eth_chainId", [], {timeoutMs: 3500});
    if (typeof id === "string" && /^0x[0-9a-f]+$/i.test(id) && BigInt(id) === BigInt(chain.chainId)) return endpoint;
  }
  throw unreadable();
}

export async function recheckPermissions(target: WatchTarget, baseline: readonly Permission[], services = io, now = Date.now()): Promise<Permission[]> {
  const {network, address} = normalizeWatchTarget(target.network, target.address);
  if (!baseline.length) return [];
  const active = network === "solana"
    ? await readSolAccounts(address, baseline.map(solAccount), services)
    : await readEvmPermissions(address, await validatedEvmEndpoint(network as EvmChainKey, services), baseline, services, now);
  // Scheduled reviews only report survivors of the original baseline, never replacements.
  const keys = new Set(active.filter(p => target.reminder?.scope !== "unlimited" || p.unlimited).map(p => p.key));
  return baseline.filter(p => keys.has(p.key));
}

const MAX_SAVED_TOKENS = 60;

/**
 * Counts live approvals to the given contracts. It reads major tokens and every token
 * saved for this wallet, straight from the network. The address goes to no other service.
 */
export async function findExploitedApprovals(target: WatchTarget & { saved: readonly Permission[] },
  spenders: readonly string[], services = io, now = Date.now()) {
  const {network, address} = normalizeWatchTarget(target.network, target.address);
  const counts = new Map<string, number>();
  if (network === "solana" || !spenders.length) return {counts, complete: true};
  const chain = network as EvmChainKey;
  const saved = target.saved.map(p => ({...p, parts: p.key.split(":")}))
    .filter(({parts}) => parts.length === 3 && isValidEvmAddress(parts[1]) && isValidEvmAddress(parts[2]));
  const tokens = new Set([
    ...EVM_CHAINS[chain].canonicalTokens.map(token => token.address.toLowerCase()),
    ...(COMPROMISED_PROBE_TOKENS[chain] ?? []),
    ...[...new Set(saved.map(({parts}) => parts[1].toLowerCase()))].slice(0, MAX_SAVED_TOKENS),
  ]);
  const candidates = new Map<string, Permission>();
  for (const spender of spenders) for (const token of tokens) {
    const key = ["erc20", token, spender].join(":");
    candidates.set(key, {key, label: ""});
  }
  for (const {parts: [kind, token, spender]} of saved) {
    if (kind !== "permit2" || !spenders.includes(spender.toLowerCase())) continue;
    const key = [kind, token.toLowerCase(), spender.toLowerCase()].join(":");
    candidates.set(key, {key, label: ""});
  }

  const endpoint = await validatedEvmEndpoint(chain, services);
  const list = [...candidates.values()], active: Permission[] = [];
  let complete = true;
  for (let i = 0; i < list.length; i += 12) {
    const group = list.slice(i, i + 12);
    try { active.push(...await readEvmPermissions(address, endpoint, group, services, now)); }
    catch {
      // One broken token contract must not hide an approval on the others.
      const results = await Promise.allSettled(group.map(item => readEvmPermissions(address, endpoint, [item], services, now)));
      for (const result of results) {
        if (result.status === "fulfilled") active.push(...result.value);
        else complete = false;
      }
    }
  }
  for (const {key} of active) {
    const spender = key.split(":")[2];
    counts.set(spender, (counts.get(spender) ?? 0) + 1);
  }
  return {counts, complete};
}

async function readEvmPermissions(address: string, endpoint: string, candidates: readonly Permission[],
  services: typeof io, now: number, discoveryBlock?: number): Promise<Permission[]> {
  if (!candidates.length) return [];
  // Pin all reads to one reported height, including both halves of a Permit2 approval.
  const block = await services.evm<string>([endpoint], "eth_blockNumber", [], {timeoutMs: 3500});
  if (typeof block !== "string" || !/^0x[0-9a-f]+$/i.test(block) || BigInt(block) < BigInt(discoveryBlock ?? 1)) throw unreadable();
  // Spenders of the same token share its decimals and the ERC-20 approval backing Permit2.
  const reads = new Map<string, Promise<string | null>>();
  const call = (to: string, data: string) => {
    const key = to.toLowerCase() + data;
    if (!reads.has(key)) reads.set(key, services.evm<string>([endpoint], "eth_call", [{to, data}, block], {timeoutMs: 4000}));
    return reads.get(key)!;
  };
  const erc20 = async (token: string, spender: string) => {
    const word = await call(token, `0xdd62ed3e${padAddress32(address)}${padAddress32(spender)}`);
    if (typeof word !== "string" || !/^0x[0-9a-f]{64}$/i.test(word)) throw unreadable();
    return BigInt(word);
  };
  // Discovery may default unknown decimals to 18. Only use an actual decimals() response for display.
  const readDecimals = async (token: string) => {
    const word = await call(token, "0x313ce567").catch(() => null);
    if (typeof word !== "string" || !/^0x[0-9a-f]{64}$/i.test(word)) return;
    const decimals = Number(BigInt(word));
    return validDecimals(decimals) ? decimals : undefined;
  };
  const active: Permission[] = [];
  for (let i = 0; i < candidates.length; i += 12) {
    const chunk = candidates.slice(i, i + 12);
    const results = await Promise.all(chunk.map(async ({key, label}): Promise<Permission | null> => {
      const [kind, token, spender, extra] = key.split(":");
      if (extra !== undefined || !token || !spender || !isValidEvmAddress(token) || !isValidEvmAddress(spender)) throw unreadable();
      let amount: bigint, unlimited: boolean, expiry: number | undefined;
      if (kind === "erc20") {
        amount = await erc20(token, spender);
        unlimited = amount >= ERC20_UNLIMITED_THRESHOLD;
      } else if (kind === "permit2") {
        const word = await call(PERMIT2_SINGLETON, `0x927da105${padAddress32(address)}${padAddress32(token)}${padAddress32(spender)}`);
        if (typeof word !== "string" || !/^0x[0-9a-f]{192}$/i.test(word)) throw unreadable();
        const limit = BigInt("0x"+word.slice(2,66)), expiration = BigInt("0x"+word.slice(66,130)), nonce = BigInt("0x"+word.slice(130));
        if (limit >= 1n << 160n || expiration >= 1n << 48n || nonce >= 1n << 48n) throw unreadable();
        expiry = Number(expiration);
        if (limit === 0n || expiry < Math.floor(now / 1000)) return null;
        const allowance = await erc20(token, PERMIT2_SINGLETON);
        amount = allowance < limit ? allowance : limit;
        unlimited = limit >= PERMIT2_UNLIMITED_THRESHOLD && allowance >= ERC20_UNLIMITED_THRESHOLD;
      } else throw unreadable();
      if (amount === 0n) return null;
      const decimals = discoveryBlock ? await readDecimals(token) : undefined;
      return {key, label, amount: amount.toString(), unlimited,
        ...(expiry !== undefined && {expiry}), ...(decimals !== undefined && {decimals})};
    }));
    for (const result of results) if (result) active.push(result);
  }
  return active;
}
