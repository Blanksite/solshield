import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { ERC20_UNLIMITED_THRESHOLD, PERMIT2_UNLIMITED_THRESHOLD, fetchLiveEvmSnapshot } from "../evm-detox";
import { EVM_CHAINS, type EvmChainKey, evmRpcCall, isValidEvmAddress, padAddress32, PERMIT2_SINGLETON } from "../evm-security";
import { finalizedMainnetRpc } from "../rings-receipt";
import { fetchDasTokenAccounts, resolveDasRpcUrl } from "../solana-token-lookup";
import { formatShortAddress, validateSolanaMintAddress } from "../token-config";
import { getVerifiedCanonicalAsset } from "../token-scanner";
import { U64_UNLIMITED_THRESHOLD } from "../wallet-detox";
import type { ReminderPreferences } from "./preferences";

type WatchTarget = {network: string; address: string; reminder?: ReminderPreferences};
type Permission = {key: string; label: string};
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
  owner?: string; mint?: string; delegate?: string; delegatedAmount?: {amount?: string};
}}}};

function solPermission(account: ParsedAccount, address: string, expectedOwner: string, minimum: bigint): Permission | null {
  const parsed = account?.data?.parsed, info = parsed?.info;
  if (!programs.includes(account?.owner ?? "")) return null;
  if (parsed?.type === "mint" || parsed?.type === "multisig") return null;
  if (parsed?.type !== "account" || !info || !solAddress(info.owner) || !solAddress(info.mint)) throw unreadable();
  if (info.owner !== expectedOwner || !info.delegate) return null;
  if (!solAddress(info.delegate) || typeof info.delegatedAmount?.amount !== "string" ||
      !/^(0|[1-9]\d{0,19})$/.test(info.delegatedAmount.amount)) throw unreadable();
  const amount = BigInt(info.delegatedAmount.amount);
  if (amount >= 1n << 64n) throw unreadable();
  if (amount < minimum) return null;
  const token = getVerifiedCanonicalAsset(info.mint)?.symbol || formatShortAddress(info.mint);
  return {key: ["spl", account.owner, address, info.mint, info.delegate].join(":"),
    label: `${token} · delegate ${formatShortAddress(info.delegate)}`};
}

async function solBaseline(owner: string, minimum: bigint, services: typeof io) {
  let scanFailed = false;
  const batches = await Promise.all(programs.map(async program => {
    const response = await services.sol("getTokenAccountsByOwner", [owner, {programId: program}, {encoding: "jsonParsed", commitment: "finalized"}]);
    if (response?.error || !Array.isArray(response?.result?.value)) {
      scanFailed = true;
      return null;
    }
    const found: Permission[] = [];
    for (const row of response.result.value) {
      if (!solAddress(row?.pubkey) || row?.account?.owner !== program || row.account.data?.parsed?.info?.owner !== owner) throw unreadable();
      const active = solPermission(row.account, row.pubkey, owner, minimum);
      if (active) found.push(active);
    }
    return found;
  }));
  if (!scanFailed) return batches.flat() as Permission[];

  // Agave v4.5.0 deprecates rpc_accounts_scan; fall back to DAS + getMultipleAccounts if configured.
  const dasUrl = resolveDasRpcUrl();
  const dasAccounts = dasUrl ? await fetchDasTokenAccounts({ rpcUrl: dasUrl, owner }) : null;
  if (!dasAccounts) throw unreadable();
  const addrs = dasAccounts.map(item => item.address).filter(solAddress);
  const found: Permission[] = [];
  for (let i = 0; i < addrs.length; i += 100) {
    const chunk = addrs.slice(i, i + 100);
    const res = await services.sol("getMultipleAccounts", [chunk, {encoding: "jsonParsed", commitment: "finalized"}]);
    const rows = res?.result?.value;
    if (res?.error || !Array.isArray(rows) || rows.length !== chunk.length) throw unreadable();
    for (let ix = 0; ix < rows.length; ix++) {
      if (!rows[ix]) continue;
      if (!solAddress(rows[ix]?.owner)) throw unreadable();
      const active = solPermission(rows[ix], chunk[ix], owner, minimum);
      if (active) found.push(active);
    }
  }
  return found;
}

async function solRecheck(owner: string, baseline: readonly Permission[], minimum: bigint, services: typeof io) {
  const output: Permission[] = [];
  for (let i = 0; i < baseline.length; i += 100) {
    const group = baseline.slice(i, i + 100);
    const addresses = group.map(permission => {
      const [kind, program, account, mint, delegate, extra] = permission.key.split(":");
      if (extra !== undefined || kind !== "spl" || !programs.includes(program) || ![account, mint, delegate].every(solAddress)) throw unreadable();
      return account;
    });
    const response = await services.sol("getMultipleAccounts", [addresses, {encoding: "jsonParsed", commitment: "finalized"}]);
    const rows = response?.result?.value;
    if (response?.error || !Array.isArray(rows) || rows.length !== group.length) throw unreadable();
    for (let ix = 0; ix < rows.length; ix++) {
      if (rows[ix] === null) continue; // Closed account on this chain.
      if (!solAddress(rows[ix]?.owner)) throw unreadable();
      if (solPermission(rows[ix], addresses[ix], owner, minimum)?.key === group[ix].key) output.push(group[ix]);
    }
  }
  return output;
}

function symbolOrAddress(symbol: string | null | undefined, token: string) {
  return symbol && /^[a-zA-Z0-9_.-]{1,16}$/.test(symbol) ? symbol : formatShortAddress(token);
}

export async function snapshotPermissions(target: WatchTarget, services = io): Promise<Permission[]> {
  const {network, address} = normalizeWatchTarget(target.network, target.address);
  if (network === "solana") return solBaseline(address, target.reminder?.scope === "unlimited" ? U64_UNLIMITED_THRESHOLD : 1n, services);
  const endpoint = await validatedEvmEndpoint(network as EvmChainKey, services);
  const snapshot = await services.evmSnapshot(address, network as EvmChainKey, {verifiedRpcUrls: [endpoint]});
  if (!snapshot.discoveryReady) throw unreadable();
  const permissions: Permission[] = [];
  for (const item of snapshot.allowances) {
    if (!isValidEvmAddress(item.tokenAddress) || !isValidEvmAddress(item.spenderAddress)) throw unreadable();
    const token = item.tokenAddress.toLowerCase(), spender = item.spenderAddress.toLowerCase();
    permissions.push({key: [item.kind, token, spender].join(":"),
      label: `${symbolOrAddress(item.symbol, token)} · ${item.kind === "permit2" ? "Permit2" : "ERC-20"} · ${formatShortAddress(spender)}`});
  }
  // Verify the positively discovered candidates on this chain, including the ERC-20 approval backing a Permit2 allowance.
  return recheckPermissions(target, permissions, services);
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
  const unlimited = target.reminder?.scope === "unlimited";
  if (!baseline.length) return [];
  if (network === "solana") return solRecheck(address, baseline, unlimited ? U64_UNLIMITED_THRESHOLD : 1n, services);
  const endpoint = await validatedEvmEndpoint(network as EvmChainKey, services);
  // Pin all reads to one reported height, including both halves of a Permit2 approval.
  const block = await services.evm<string>([endpoint], "eth_blockNumber", [], {timeoutMs: 3500});
  if (typeof block !== "string" || !/^0x[0-9a-f]+$/i.test(block) || BigInt(block) <= 0n) throw unreadable();
  const call = (to: string, data: string) => services.evm<string>([endpoint], "eth_call", [{to, data}, block], {timeoutMs: 4000});
  const erc20 = async (token: string, spender: string) => {
    const word = await call(token, `0xdd62ed3e${padAddress32(address)}${padAddress32(spender)}`);
    if (typeof word !== "string" || !/^0x[0-9a-f]{64}$/i.test(word)) throw unreadable();
    return BigInt(word) >= (unlimited ? ERC20_UNLIMITED_THRESHOLD : 1n);
  };
  const active: Permission[] = [];
  for (let i = 0; i < baseline.length; i += 12) {
    const chunk = baseline.slice(i, i + 12);
    const results = await Promise.all(chunk.map(async permission => {
      const [kind, token, spender, extra] = permission.key.split(":");
      if (extra !== undefined || !isValidEvmAddress(token) || !isValidEvmAddress(spender)) throw unreadable();
      if (kind === "erc20") return erc20(token, spender);
      if (kind !== "permit2") throw unreadable();
      const word = await call(PERMIT2_SINGLETON, `0x927da105${padAddress32(address)}${padAddress32(token)}${padAddress32(spender)}`);
      if (typeof word !== "string" || !/^0x[0-9a-f]{192}$/i.test(word)) throw unreadable();
      const amount = BigInt("0x"+word.slice(2,66)), expiry = BigInt("0x"+word.slice(66,130)), nonce = BigInt("0x"+word.slice(130));
      if (amount >= 1n << 160n || expiry >= 1n << 48n || nonce >= 1n << 48n) throw unreadable();
      return amount >= (unlimited ? PERMIT2_UNLIMITED_THRESHOLD : 1n) &&
        expiry >= BigInt(Math.floor(now / 1000)) && erc20(token, PERMIT2_SINGLETON);
    }));
    active.push(...chunk.filter((_, index) => results[index]));
  }
  return active;
}
