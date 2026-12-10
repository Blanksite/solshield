import {
  createBurnCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import {
  analyzeBase64Transaction,
  type DeterministicSimulationReport,
} from "./solana-parser";
import { SHIELD_LAUNCH_MINT, validateSolanaMintAddress } from "./token-config";
import { resolveDetoxRpcCandidates } from "./wallet-detox";

export const SHIELD_LAUNCH_DECIMALS = 6;
const MAX_U64 = (1n << 64n) - 1n;

export type BurnTokenProgramKind = "token-2022" | "spl-token";

export interface ShieldBurnBalanceSnapshot {
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: BurnTokenProgramKind;
  tokenProgramId: string;
  tokenAccount: string;
  balanceRaw: string;
  balanceUi: string;
  rpcOk: boolean;
}

export interface SafeTokenBurnArtifact {
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: BurnTokenProgramKind;
  tokenProgramId: string;
  tokenAccount: string;
  amountRaw: string;
  amountUi: string;
  recentBlockhash: string;
  transactionBase64: string;
  preflight: DeterministicSimulationReport;
}

export interface PreparedShieldBurnResult extends SafeTokenBurnArtifact {
  balanceRaw: string;
  balanceUi: string;
}

interface ParsedMintSnapshot {
  owner?: string;
  data?: {
    parsed?: {
      info?: {
        decimals?: number;
      };
    };
  };
}

interface ParsedTokenAccountSnapshot {
  data?: {
    parsed?: {
      info?: {
        mint?: string;
        owner?: string;
        tokenAmount?: {
          amount?: string;
        };
      };
    };
  };
}

/**
 * Parses a positive human-readable decimal token string into raw base units (`bigint`)
 * without floating-point precision loss.
 */
export function parseTokenUiAmountToRaw(
  rawInput: string,
  decimals = SHIELD_LAUNCH_DECIMALS
): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("Token decimals must be an integer between 0 and 18.");
  }
  const normalized = rawInput.trim().replace(/,/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    throw new Error("Enter a valid positive token amount (digits and decimal point only).");
  }
  const [wholePart, fracPart = ""] = normalized.split(".");
  if (fracPart.length > decimals) {
    throw new Error(`Amount supports at most ${decimals} decimal places.`);
  }
  const scale = 10n ** BigInt(decimals);
  const whole = BigInt(wholePart) * scale;
  const frac = fracPart ? BigInt(fracPart.padEnd(decimals, "0")) : 0n;
  const raw = whole + frac;
  if (raw <= 0n) {
    throw new Error("Burn amount must be greater than zero.");
  }
  if (raw > MAX_U64) {
    throw new Error("Burn amount exceeds Solana u64 limit.");
  }
  return raw;
}

/**
 * Formats raw base units (`bigint`) to an exact decimal string without float drift.
 */
export function formatTokenRawToUi(
  raw: bigint,
  decimals = SHIELD_LAUNCH_DECIMALS
): string {
  if (raw < 0n) throw new Error("Token amount cannot be negative.");
  if (decimals === 0) return raw.toString();
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = raw % base;
  if (frac === 0n) return whole.toString();
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${whole.toString()}.${fracStr}`;
}

export function resolveTokenProgramKey(kind: BurnTokenProgramKind): PublicKey {
  return kind === "spl-token" ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID;
}

/**
 * Derives the canonical Associated Token Account for a wallet and mint under
 * Token-2022 (default for launch `$SHIELD`) or legacy SPL Token.
 */
export function deriveBurnTokenAccount(
  ownerAddress: string,
  mintAddress = SHIELD_LAUNCH_MINT,
  tokenProgram: BurnTokenProgramKind = "token-2022"
): string {
  const ownerPk = new PublicKey(ownerAddress.trim());
  const mintPk = new PublicKey(mintAddress.trim());
  return getAssociatedTokenAddressSync(
    mintPk,
    ownerPk,
    true,
    resolveTokenProgramKey(tokenProgram)
  ).toBase58();
}

async function rpcJsonPost<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
  fetchImpl: typeof fetch
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: unknown };
    if (json.error) return null;
    return json.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads mint metadata and the owner's Associated Token Account balance in a single
 * Agave v4.5.0-compatible `getMultipleAccounts` RPC call across mainnet fallbacks.
 */
export async function inspectMintAndOwnerBurnBalance(params: {
  owner: string;
  mint?: string;
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<ShieldBurnBalanceSnapshot> {
  const owner = validateSolanaMintAddress(params.owner);
  if (!owner) throw new Error("Enter a valid Solana wallet address.");
  const mint = validateSolanaMintAddress(params.mint ?? SHIELD_LAUNCH_MINT);
  if (!mint) throw new Error("Invalid Solana mint address.");

  const fetchImpl = params.fetchImpl ?? fetch;
  const ataToken2022 = deriveBurnTokenAccount(owner, mint, "token-2022");
  const ataSpl = deriveBurnTokenAccount(owner, mint, "spl-token");
  const candidates = resolveDetoxRpcCandidates("mainnet", params.rpcUrl);

  for (const url of candidates) {
    const multi = await rpcJsonPost<{
      value?: Array<(ParsedMintSnapshot & ParsedTokenAccountSnapshot) | null>;
    }>(url, "getMultipleAccounts", [[mint, ataToken2022, ataSpl], { encoding: "jsonParsed" }], fetchImpl);

    if (!multi || !Array.isArray(multi.value)) continue;
    const [mintSnap, t22Snap, splSnap] = multi.value;
    const isSplMint = mintSnap?.owner === TOKEN_PROGRAM_ID.toBase58();
    const tokenProgram: BurnTokenProgramKind = isSplMint ? "spl-token" : "token-2022";
    const tokenProgramId = resolveTokenProgramKey(tokenProgram).toBase58();
    const decimalsRaw = mintSnap?.data?.parsed?.info?.decimals;
    const decimals =
      typeof decimalsRaw === "number" && Number.isInteger(decimalsRaw) && decimalsRaw >= 0 && decimalsRaw <= 18
        ? decimalsRaw
        : SHIELD_LAUNCH_DECIMALS;

    const chosenSnap = tokenProgram === "spl-token" ? splSnap : t22Snap;
    const chosenAta = tokenProgram === "spl-token" ? ataSpl : ataToken2022;
    const parsedInfo = chosenSnap?.data?.parsed?.info;
    let raw = 0n;
    if (
      parsedInfo &&
      (!parsedInfo.mint || parsedInfo.mint === mint) &&
      (!parsedInfo.owner || parsedInfo.owner === owner) &&
      parsedInfo.tokenAmount?.amount &&
      /^\d+$/.test(parsedInfo.tokenAmount.amount)
    ) {
      raw = BigInt(parsedInfo.tokenAmount.amount);
    }

    return {
      owner,
      mint,
      decimals,
      tokenProgram,
      tokenProgramId,
      tokenAccount: chosenAta,
      balanceRaw: raw.toString(),
      balanceUi: formatTokenRawToUi(raw, decimals),
      rpcOk: true,
    };
  }

  return {
    owner,
    mint,
    decimals: SHIELD_LAUNCH_DECIMALS,
    tokenProgram: "token-2022",
    tokenProgramId: TOKEN_2022_PROGRAM_ID.toBase58(),
    tokenAccount: ataToken2022,
    balanceRaw: "0",
    balanceUi: "0",
    rpcOk: false,
  };
}

/**
 * Constructs an unsigned single-instruction Token-2022 / SPL `BurnChecked` transaction
 * and verifies it through SolShield's deterministic Pre-Flight Firewall parser.
 */
export function buildSafeTokenBurnTransaction(params: {
  owner: string;
  mint?: string;
  decimals?: number;
  tokenProgram?: BurnTokenProgramKind;
  amountRaw: bigint;
  recentBlockhash: string;
}): SafeTokenBurnArtifact {
  const owner = validateSolanaMintAddress(params.owner);
  if (!owner) throw new Error("Invalid wallet owner address.");
  const mint = validateSolanaMintAddress(params.mint ?? SHIELD_LAUNCH_MINT);
  if (!mint) throw new Error("Invalid token mint address.");

  const decimals = params.decimals ?? SHIELD_LAUNCH_DECIMALS;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("Invalid token decimals.");
  }
  if (typeof params.amountRaw !== "bigint" || params.amountRaw <= 0n || params.amountRaw > MAX_U64) {
    throw new Error("Burn amount must be a positive u64 integer.");
  }
  const blockhash = params.recentBlockhash.trim();
  if (!validateSolanaMintAddress(blockhash)) {
    throw new Error("A valid Solana recentBlockhash is required.");
  }

  const tokenProgram: BurnTokenProgramKind = params.tokenProgram ?? "token-2022";
  const programPk = resolveTokenProgramKey(tokenProgram);
  const ownerPk = new PublicKey(owner);
  const mintPk = new PublicKey(mint);
  const ataPk = getAssociatedTokenAddressSync(mintPk, ownerPk, true, programPk);

  const tx = new Transaction({
    feePayer: ownerPk,
    recentBlockhash: blockhash,
  });
  tx.add(
    createBurnCheckedInstruction(
      ataPk,
      mintPk,
      ownerPk,
      params.amountRaw,
      decimals,
      [],
      programPk
    )
  );

  const transactionBase64 = Buffer.from(
    tx.serialize({ requireAllSignatures: false, verifySignatures: false })
  ).toString("base64");

  const preflight = analyzeBase64Transaction(transactionBase64);
  if (
    preflight.deterministicClassification !== "SAFE" ||
    preflight.threatFlags.length > 0 ||
    preflight.instructions.length !== 1 ||
    preflight.instructions[0]?.programId !== programPk.toBase58() ||
    !preflight.instructions[0]?.instructionName.endsWith("BurnChecked")
  ) {
    throw new Error("Constructed burn transaction failed SolShield pre-flight verification.");
  }

  return {
    owner,
    mint,
    decimals,
    tokenProgram,
    tokenProgramId: programPk.toBase58(),
    tokenAccount: ataPk.toBase58(),
    amountRaw: params.amountRaw.toString(),
    amountUi: formatTokenRawToUi(params.amountRaw, decimals),
    recentBlockhash: blockhash,
    transactionBase64,
    preflight,
  };
}

/**
 * Resolves live Token-2022 / SPL balance + fresh mainnet blockhash and returns a
 * pre-flight-verified unsigned `BurnChecked` transaction ready for wallet signing.
 */
export async function prepareSafeShieldBurnTransaction(params: {
  owner: string;
  amountUi?: string;
  amountRaw?: string;
  mint?: string;
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
  blockhashOverride?: string;
}): Promise<PreparedShieldBurnResult> {
  const snapshot = await inspectMintAndOwnerBurnBalance({
    owner: params.owner,
    mint: params.mint,
    rpcUrl: params.rpcUrl,
    fetchImpl: params.fetchImpl,
  });

  if (!snapshot.rpcOk && !params.blockhashOverride) {
    throw new Error("Unable to reach Solana mainnet RPC to verify token balance.");
  }

  const amountRaw =
    typeof params.amountRaw === "string" && /^\d+$/.test(params.amountRaw.trim())
      ? BigInt(params.amountRaw.trim())
      : parseTokenUiAmountToRaw(params.amountUi ?? "", snapshot.decimals);

  if (amountRaw <= 0n || amountRaw > MAX_U64) {
    throw new Error("Burn amount must be greater than zero.");
  }

  const availableRaw = BigInt(snapshot.balanceRaw);
  if (snapshot.rpcOk && amountRaw > availableRaw) {
    throw new Error(
      `Requested burn (${formatTokenRawToUi(amountRaw, snapshot.decimals)} $SHIELD) exceeds wallet balance (${snapshot.balanceUi} $SHIELD).`
    );
  }

  let recentBlockhash = params.blockhashOverride?.trim() || "";
  if (!recentBlockhash) {
    const candidates = resolveDetoxRpcCandidates("mainnet", params.rpcUrl);
    for (const url of candidates) {
      try {
        const connection = new Connection(url, "confirmed");
        const latest = await connection.getLatestBlockhash("confirmed");
        recentBlockhash = latest.blockhash;
        break;
      } catch {
        // try next RPC candidate
      }
    }
  }
  if (!recentBlockhash) {
    throw new Error("Unable to fetch recent Solana mainnet blockhash.");
  }

  const artifact = buildSafeTokenBurnTransaction({
    owner: snapshot.owner,
    mint: snapshot.mint,
    decimals: snapshot.decimals,
    tokenProgram: snapshot.tokenProgram,
    amountRaw,
    recentBlockhash,
  });

  return {
    ...artifact,
    balanceRaw: snapshot.balanceRaw,
    balanceUi: snapshot.balanceUi,
  };
}
