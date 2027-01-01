import { responseLanguageInstruction, type SiteLanguage } from "./site-language";
import { getRugCheckReport, indexedHolderAmount, indexedPoolAccounts, type RugCheckReport } from "./buildcheck/rugcheck-report";
import { rankHolderAccounts, type HolderAccount, type HolderSnapshot } from "./holder-concentration";
import { readHolderVaults } from "./holder-vaults";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  ExtensionType,
  Mint,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getDefaultAccountState,
  getExtensionTypes,
  getPausableConfig,
  getTokenMetadata,
  getTransferFeeConfig,
  unpackMint,
  unpackAccount,
} from "@solana/spl-token";
import { DEFAULT_VENICE_MODEL, VENICE_API_BASE_URL } from "./venice-ai";
import { describeVeniceReply, VENICE_ANSWER_ONLY, warnVeniceFallback } from "./venice-params";
import { readToken2022Controls } from "./token-2022-controls";
import { fetchDasTokenAccounts, resolveDasRpcUrl } from "./solana-token-lookup";

const SOLANA_MAINNET_RPC =
  process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
const FALLBACK_SOLANA_RPC = "https://solana-rpc.publicnode.com";

const METAPLEX_METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);

export interface TokenRiskFlag {
  code:
    | "MINT_AUTHORITY_ACTIVE"
    | "FREEZE_AUTHORITY_ACTIVE"
    | "TOKEN_2022_PERMANENT_DELEGATE"
    | "TOKEN_2022_TRANSFER_HOOK"
    | "TOKEN_2022_TRANSFER_HOOK_LATER"
    | "TOKEN_2022_TRANSFER_FEE"
    | "TOKEN_2022_NON_TRANSFERABLE"
    | "TOKEN_2022_DEFAULT_FROZEN"
    | "TOKEN_2022_PAUSABLE"
    | "TOKEN_2022_MINT_CLOSE_AUTHORITY"
    | "HIGH_TOP5_CONCENTRATION"
    | "MODERATE_TOP5_CONCENTRATION"
    | "ZERO_SUPPLY";
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  description: string;
}

export interface TopHolderEntry {
  address: string;
  uiAmount: number;
  pctOfSupply: number;
}

export type VerifiedAssetCategory =
  | "REGULATED_STABLECOIN"
  | "LIQUID_STAKING"
  | "NATIVE_WRAPPED";

export interface VerifiedCanonicalAsset {
  mint: string;
  symbol: string;
  name: string;
  issuer: string;
  category: VerifiedAssetCategory;
  officialDomain?: string;
  custodialIssuerAuthorities: boolean;
  custodyNote: string;
}

/**
 * Exact Base58 registry of canonical institutional stablecoins, wrapped native SOL,
 * and blue-chip LSTs on Solana Mainnet. Matched strictly by mint address (never by
 * token name/symbol) so spoofed lookalike mints are still flagged as CRITICAL rug risks.
 */
export const VERIFIED_CANONICAL_MINTS: Record<string, VerifiedCanonicalAsset> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin",
    issuer: "Circle",
    category: "REGULATED_STABLECOIN",
    officialDomain: "circle.com",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical Circle USDC on Solana. Active mint and freeze authorities are expected for fiat-backed issuance and regulatory compliance rather than rug-pull risk.",
  },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    symbol: "USDT",
    name: "Tether USD",
    issuer: "Tether",
    category: "REGULATED_STABLECOIN",
    officialDomain: "tether.to",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical Tether USDT on Solana. Active mint and freeze authorities are maintained by Tether for reserve issuance and compliance enforcement.",
  },
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": {
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    symbol: "PYUSD",
    name: "PayPal USD",
    issuer: "Paxos / PayPal",
    category: "REGULATED_STABLECOIN",
    officialDomain: "paypal.com",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical PayPal USD (Token-2022). Mint, freeze, PermanentDelegate, and TransferHook extensions are NYDFS-regulated issuer compliance controls.",
  },
  HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr: {
    mint: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
    symbol: "EURC",
    name: "Euro Coin",
    issuer: "Circle",
    category: "REGULATED_STABLECOIN",
    officialDomain: "circle.com",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical Circle EURC on Solana. Active mint and freeze authorities belong to Circle's regulated euro reserve operations.",
  },
  USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA: {
    mint: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
    symbol: "USDS",
    name: "USDS",
    issuer: "Sky Protocol",
    category: "REGULATED_STABLECOIN",
    officialDomain: "sky.money",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical USDS on Solana. Protocol-managed mint and compliance authorities are expected.",
  },
  So11111111111111111111111111111111111111112: {
    mint: "So11111111111111111111111111111111111111112",
    symbol: "SOL",
    name: "Wrapped SOL",
    issuer: "Solana Native SPL",
    category: "NATIVE_WRAPPED",
    officialDomain: "solana.com",
    custodialIssuerAuthorities: false,
    custodyNote:
      "Canonical Native Wrapped SOL mint on Solana. Supply reflects wrapped lamport accounts dynamically.",
  },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: {
    mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    symbol: "JitoSOL",
    name: "Jito Staked SOL",
    issuer: "Jito Stake Pool",
    category: "LIQUID_STAKING",
    officialDomain: "jito.network",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical JitoSOL liquid staking token. Mint authority is controlled by the audited SPL Stake Pool program for deposits and epoch rewards.",
  },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: {
    mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
    symbol: "mSOL",
    name: "Marinade Staked SOL",
    issuer: "Marinade Finance",
    category: "LIQUID_STAKING",
    officialDomain: "marinade.finance",
    custodialIssuerAuthorities: true,
    custodyNote:
      "Canonical Marinade mSOL liquid staking token. Mint authority is governed by Marinade's on-chain staking program.",
  },
};

export function getVerifiedCanonicalAsset(
  mintAddress: string
): VerifiedCanonicalAsset | null {
  return VERIFIED_CANONICAL_MINTS[mintAddress.trim()] ?? null;
}

export class NonMintAccountError extends Error {
  constructor(readonly address: string, readonly owner: string) {
    super(`Address ${address} is owned by ${owner}, not an SPL Token or Token-2022 Mint account. Paste a Token CA rather than a personal wallet.`);
  }
}

export interface TokenScanReport {
  mintAddress: string;
  tokenProgram: "SPL Token" | "Token-2022";
  programId: string;
  isToken2022: boolean;
  isPumpFunSuffix: boolean;
  verifiedAsset?: VerifiedCanonicalAsset | null;
  name: string | null;
  symbol: string | null;
  decimals: number;
  rawSupply: string;
  supplyUi: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string[];
  transferFeeBps: number | null;
  permanentDelegate: string | null;
  transferHookProgramId: string | null;
  /** Who can put a program on every transfer later, also while there is none yet. */
  transferHookAuthority?: string | null;
  defaultAccountState: string | null;
  topHolders: TopHolderEntry[];
  holderSnapshot?: HolderSnapshot;
  top5Pct: number;
  top10Pct: number;
  riskScore: number;
  classification: "SAFE" | "CAUTION" | "CRITICAL";
  recommendedAction: "VERIFIED_SAFE" | "DYOR_CAUTION" | "HIGH_RUG_RISK";
  executiveSummary: string;
  summaryLanguage?: SiteLanguage;
  flags: TokenRiskFlag[];
  slot: number;
  latencyMs: number;
  inferenceMode: "venice-live-api" | "deterministic-fallback";
  privacyAttestation: string;
}

const EXTENSION_LABELS: Record<number, string> = {
  [ExtensionType.TransferFeeConfig]: "TransferFeeConfig",
  [ExtensionType.MintCloseAuthority]: "MintCloseAuthority",
  [ExtensionType.ConfidentialTransferMint]: "ConfidentialTransferMint",
  [ExtensionType.DefaultAccountState]: "DefaultAccountState",
  [ExtensionType.ImmutableOwner]: "ImmutableOwner",
  [ExtensionType.NonTransferable]: "NonTransferable",
  [ExtensionType.InterestBearingConfig]: "InterestBearingConfig",
  [ExtensionType.PermanentDelegate]: "PermanentDelegate",
  [ExtensionType.TransferHook]: "TransferHook",
  16: "ConfidentialTransferFee",
  17: "ConfidentialTransferFeeAmount",
  [ExtensionType.MetadataPointer]: "MetadataPointer",
  [ExtensionType.TokenMetadata]: "TokenMetadata",
  [ExtensionType.GroupPointer]: "GroupPointer",
  [ExtensionType.TokenGroup]: "TokenGroup",
  [ExtensionType.GroupMemberPointer]: "GroupMemberPointer",
  [ExtensionType.TokenGroupMember]: "TokenGroupMember",
  24: "ConfidentialMintBurn",
  [ExtensionType.ScaledUiAmountConfig]: "ScaledUiAmountConfig",
  [ExtensionType.PausableConfig]: "PausableConfig",
};

/**
 * Safely extracts `name` and `symbol` from a Metaplex Metadata PDA account buffer.
 */
export function parseMetaplexMetadataNameSymbol(
  data: Buffer | Uint8Array | null | undefined
): { name: string | null; symbol: string | null } {
  if (!data || data.length < 75) {
    return { name: null, symbol: null };
  }

  try {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    // Offset 65 skips key (1) + updateAuthority (32) + mint (32)
    let offset = 65;

    const readBorshString = (): string | null => {
      if (offset + 4 > buf.length) return null;
      const len = buf.readUInt32LE(offset);
      offset += 4;
      if (len > 256 || offset + len > buf.length) return null;
      const raw = buf
        .subarray(offset, offset + len)
        .toString("utf8")
        .replace(/\0/g, "")
        .trim();
      offset += len;
      return raw || null;
    };

    const name = readBorshString();
    const symbol = readBorshString();
    return { name, symbol };
  } catch {
    return { name: null, symbol: null };
  }
}

/**
 * Computes a deterministic on-chain Rug-Shield risk report from an unpacked SPL/Token-2022 Mint
 * and optional largest-accounts concentration data.
 */
export function analyzeMintState(params: {
  mint: Mint;
  programOwner: string;
  largestAccounts?: { address: string; uiAmount: number; owner?: string }[];
  holderData?: ReturnType<typeof rankHolderAccounts>;
  slot?: number;
  metadata?: { name?: string | null; symbol?: string | null };
  latencyMs?: number;
}): TokenScanReport {
  const { mint, programOwner } = params;
  const mintAddress = mint.address.toBase58();
  const isToken2022 = programOwner === TOKEN_2022_PROGRAM_ID.toBase58();
  const isPumpFunSuffix = mintAddress.endsWith("pump");
  const verifiedAsset = getVerifiedCanonicalAsset(mintAddress);
  const isExpectedCustody = Boolean(verifiedAsset?.custodialIssuerAuthorities);
  const flags: TokenRiskFlag[] = [];
  let riskScore = 0;

  const pushCustodyAwareFlag = (cfg: {
    code: TokenRiskFlag["code"];
    custodialTitle: string;
    custodialDescription: string;
    riskSeverity: TokenRiskFlag["severity"];
    riskTitle: string;
    riskDescription: string;
    riskPoints: number;
  }) => {
    if (isExpectedCustody && verifiedAsset) {
      flags.push({
        code: cfg.code,
        severity: "LOW",
        title: cfg.custodialTitle,
        description: cfg.custodialDescription,
      });
      return;
    }
    flags.push({
      code: cfg.code,
      severity: cfg.riskSeverity,
      title: cfg.riskTitle,
      description: cfg.riskDescription,
    });
    riskScore += cfg.riskPoints;
  };

  const divisor = Math.pow(10, mint.decimals);
  const supplyUi =
    divisor > 0 ? Number(mint.supply) / divisor : Number(mint.supply);

  if (mint.supply === BigInt(0)) {
    const isNativeWrapped = verifiedAsset?.category === "NATIVE_WRAPPED";
    flags.push({
      code: "ZERO_SUPPLY",
      severity: isNativeWrapped ? "LOW" : "MEDIUM",
      title: isNativeWrapped
        ? "Dynamic Wrapped Native Supply"
        : "Zero Circulating Supply",
      description: isNativeWrapped
        ? "Native Wrapped SOL mirrors underlying SOL lamports held in wrapped token accounts."
        : "Mint currently reports 0 total supply on-chain (either pre-minted or fully burned).",
    });
    if (!isNativeWrapped) {
      riskScore += 15;
    }
  }

  if (mint.mintAuthority) {
    const authAddr = mint.mintAuthority.toBase58();
    pushCustodyAwareFlag({
      code: "MINT_AUTHORITY_ACTIVE",
      custodialTitle: `Expected Issuer Mint Authority (${verifiedAsset?.issuer})`,
      custodialDescription: `Retained by canonical ${verifiedAsset?.symbol} issuer (${authAddr}) for reserve-backed issuance/redemption or stake-pool minting.`,
      riskSeverity: "CRITICAL",
      riskTitle: "Mint Authority Still Active",
      riskDescription: `Authority ${authAddr} can mint unlimited new tokens and dilute holders at any time.`,
      riskPoints: 35,
    });
  }

  if (mint.freezeAuthority) {
    const authAddr = mint.freezeAuthority.toBase58();
    pushCustodyAwareFlag({
      code: "FREEZE_AUTHORITY_ACTIVE",
      custodialTitle: `Expected Compliance Freeze Authority (${verifiedAsset?.issuer})`,
      custodialDescription: `Maintained by ${verifiedAsset?.issuer} (${authAddr}) for regulatory/OFAC compliance — expected behavior for canonical ${verifiedAsset?.symbol}.`,
      riskSeverity: "CRITICAL",
      riskTitle: "Freeze Authority Active (Blacklist Risk)",
      riskDescription: `Authority ${authAddr} can freeze buyer token accounts and block selling.`,
      riskPoints: 40,
    });
  }

  const extensions: string[] = [];
  let transferFeeBps: number | null = null;
  let permanentDelegate: string | null = null;
  let transferHookProgramId: string | null = null;
  let transferHookAuthority: string | null = null;
  let defaultAccountState: string | null = null;

  if (isToken2022 && mint.tlvData.length > 0) {
    const extTypes = getExtensionTypes(mint.tlvData);
    for (const ext of extTypes) {
      extensions.push(EXTENSION_LABELS[ext] || `Extension(${ext})`);
    }

    ({ permanentDelegate, transferHookProgramId, transferHookAuthority } = readToken2022Controls(mint));
    if (permanentDelegate) {
      pushCustodyAwareFlag({
        code: "TOKEN_2022_PERMANENT_DELEGATE",
        custodialTitle: `Regulated Token-2022 Permanent Delegate (${verifiedAsset?.issuer})`,
        custodialDescription: `Compliance recovery delegate (${permanentDelegate}) configured by ${verifiedAsset?.issuer} under regulated stablecoin supervision.`,
        riskSeverity: "CRITICAL",
        riskTitle: "Token-2022 Permanent Delegate Enabled",
        riskDescription: `Delegate ${permanentDelegate} has protocol-level clawback authority to burn or transfer tokens directly out of any holder wallet.`,
        riskPoints: 45,
      });
    }

    if (transferHookProgramId) {
      pushCustodyAwareFlag({
        code: "TOKEN_2022_TRANSFER_HOOK",
        custodialTitle: `Verified Compliance TransferHook (${verifiedAsset?.issuer})`,
        custodialDescription: `Token-2022 TransferHook program (${transferHookProgramId}) operated by canonical ${verifiedAsset?.symbol} issuer.`,
        riskSeverity: "HIGH",
        riskTitle: "Token-2022 Custom TransferHook Program",
        riskDescription: `Every buy/sell executes custom CPI logic in ${transferHookProgramId}, which can restrict or block transfers.`,
        riskPoints: 30,
      });
    } else if (transferHookAuthority) {
      pushCustodyAwareFlag({
        code: "TOKEN_2022_TRANSFER_HOOK_LATER",
        custodialTitle: `Compliance TransferHook Reserved (${verifiedAsset?.issuer})`,
        custodialDescription: `No TransferHook program is set. ${verifiedAsset?.issuer} (${transferHookAuthority}) can set one later.`,
        riskSeverity: "MEDIUM",
        riskTitle: "Token-2022 TransferHook Can Be Added Later",
        riskDescription: `No program runs on transfers now, but ${transferHookAuthority} can add one at any time, which could then restrict or block selling.`,
        riskPoints: 15,
      });
    }

    const feeConfig = getTransferFeeConfig(mint);
    if (feeConfig) {
      transferFeeBps = feeConfig.newerTransferFee.transferFeeBasisPoints;
      if (transferFeeBps > 0) {
        flags.push({
          code: "TOKEN_2022_TRANSFER_FEE",
          severity: transferFeeBps >= 500 ? "HIGH" : "MEDIUM",
          title: `Transfer Fee Tax (${(transferFeeBps / 100).toFixed(2)}%)`,
          description: `Token-2022 automatically deducts ${(
            transferFeeBps / 100
          ).toFixed(2)}% on every transfer.`,
        });
        riskScore += transferFeeBps >= 500 ? 25 : 10;
      }
    }

    const defState = getDefaultAccountState(mint);
    if (defState) {
      defaultAccountState =
        defState.state === 2 ? "Frozen" : defState.state === 1 ? "Initialized" : "Uninitialized";
      if (defState.state === 2) {
        flags.push({
          code: "TOKEN_2022_DEFAULT_FROZEN",
          severity: "CRITICAL",
          title: "New Holder Accounts Default to Frozen",
          description:
            "Every newly created token account starts frozen, preventing transfers unless thawed by the authority.",
        });
        riskScore += 40;
      }
    }

    if (extTypes.includes(ExtensionType.NonTransferable)) {
      flags.push({
        code: "TOKEN_2022_NON_TRANSFERABLE",
        severity: "CRITICAL",
        title: "Non-Transferable Token Extension",
        description:
          "Holders cannot transfer or sell this token on decentralized exchanges.",
      });
      riskScore += 50;
    }

    if (extTypes.includes(ExtensionType.MintCloseAuthority)) {
      flags.push({
        code: "TOKEN_2022_MINT_CLOSE_AUTHORITY",
        severity: "LOW",
        title: "Mint Close Authority Present",
        description:
          "Configured authority can close the mint account once supply reaches zero.",
      });
      riskScore += 5;
    }

    const pausableConfig = getPausableConfig(mint);
    if (
      pausableConfig &&
      (pausableConfig.paused ||
        !pausableConfig.authority.equals(PublicKey.default))
    ) {
      flags.push({
        code: "TOKEN_2022_PAUSABLE",
        severity: pausableConfig.paused ? "CRITICAL" : "HIGH",
        title: pausableConfig.paused
          ? "Token-2022 Transfers Currently PAUSED"
          : "Token-2022 Pausable Authority Active",
        description: `Authority ${pausableConfig.authority.toBase58()} can halt all buys, sells, and transfers at any time.`,
      });
      riskScore += pausableConfig.paused ? 50 : 30;
    }
  }

  const { snapshot, topHolders } = params.holderData ?? rankHolderAccounts(
    (params.largestAccounts ?? []).map(row => ({
      ...row, pctOfSupply: supplyUi > 0 ? row.uiAmount / supplyUi * 100 : 0,
    })), "rpc", params.slot ?? null,
  );
  // Legacy numeric fields retain raw data when owner lookup is unavailable.
  // Consumers use the snapshot to distinguish raw balances from wallet risk.
  const top5Pct = snapshot.walletTop5Pct ?? snapshot.rawTop5Pct;
  const top10Pct = snapshot.walletTop10Pct ?? snapshot.rawTop10Pct;
  if (snapshot.walletTop5Pct !== null && top5Pct >= 80) {
    flags.push({
      code: "HIGH_TOP5_CONCENTRATION",
      severity: verifiedAsset ? "LOW" : "HIGH",
      title: `High Top-5 Concentration (${top5Pct}%)`,
      description: "The largest sampled wallets hold at least 80% of total mint supply after excluding identified vaults and burn accounts.",
    });
    if (!verifiedAsset) riskScore += 18;
  } else if (snapshot.walletTop5Pct !== null && top5Pct >= 55) {
    flags.push({
      code: "MODERATE_TOP5_CONCENTRATION",
      severity: verifiedAsset ? "LOW" : "MEDIUM",
      title: `Elevated Top-5 Concentration (${top5Pct}%)`,
      description: "The largest sampled wallets hold at least 55% of total mint supply after excluding identified vaults and burn accounts.",
    });
    if (!verifiedAsset) riskScore += 8;
  }

  const cappedScore = Math.min(100, Math.max(0, riskScore));
  const classification: "SAFE" | "CAUTION" | "CRITICAL" =
    cappedScore >= 55 ? "CRITICAL" : cappedScore >= 20 ? "CAUTION" : "SAFE";
  const recommendedAction: "VERIFIED_SAFE" | "DYOR_CAUTION" | "HIGH_RUG_RISK" =
    classification === "CRITICAL"
      ? "HIGH_RUG_RISK"
      : classification === "CAUTION"
      ? "DYOR_CAUTION"
      : "VERIFIED_SAFE";

  let executiveSummary =
    verifiedAsset && classification === "SAFE"
      ? `Verified canonical ${verifiedAsset.name} (${verifiedAsset.symbol}) issued by ${verifiedAsset.issuer}: ${verifiedAsset.custodyNote}`
      : "Clean mint telemetry: both Mint Authority and Freeze Authority are revoked, with no malicious Token-2022 clawback extensions detected.";

  if (classification === "CRITICAL") {
    const criticalTitles = flags
      .filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH")
      .map((f) => f.title)
      .slice(0, 2)
      .join(" & ");
    executiveSummary = `HIGH RUG / HONEYPOT RISK DETECTED: ${criticalTitles}. Exercise extreme caution before buying or interacting with this token.`;
  } else if (classification === "CAUTION") {
    executiveSummary = `Moderate caution: Mint/Freeze safety checks passed or partial warnings flagged (${
      flags[0]?.title || "inspect top holder distribution"
    }). Verify if the #1 account belongs to a decentralized liquidity pool.`;
  }

  return {
    mintAddress,
    tokenProgram: isToken2022 ? "Token-2022" : "SPL Token",
    programId: programOwner,
    isToken2022,
    isPumpFunSuffix,
    verifiedAsset,
    name: params.metadata?.name ?? verifiedAsset?.name ?? null,
    symbol: params.metadata?.symbol ?? verifiedAsset?.symbol ?? null,
    decimals: mint.decimals,
    rawSupply: mint.supply.toString(),
    supplyUi,
    mintAuthority: mint.mintAuthority ? mint.mintAuthority.toBase58() : null,
    freezeAuthority: mint.freezeAuthority
      ? mint.freezeAuthority.toBase58()
      : null,
    extensions,
    transferFeeBps,
    permanentDelegate,
    transferHookProgramId,
    transferHookAuthority,
    defaultAccountState,
    topHolders,
    holderSnapshot: snapshot,
    top5Pct,
    top10Pct,
    riskScore: cappedScore,
    classification,
    recommendedAction,
    executiveSummary,
    flags,
    slot: params.slot ?? 0,
    latencyMs: params.latencyMs ?? 0,
    inferenceMode: "deterministic-fallback",
    privacyAttestation:
      "Analyzed live from Solana Mainnet RPC + Deterministic On-Chain Token Audit Engine (Zero Wallet Tracking).",
  };
}

/**
 * Fetches live Mainnet Mint account data, Metaplex metadata, largest token holders,
 * and optional Venice AI zero-retention security verdict.
 */
export async function scanSolanaTokenMint(
  mintAddress: string,
  options?: { lang?: SiteLanguage; veniceApiKey?: string; rpcUrl?: string; indexedReport?: Promise<RugCheckReport | null>; deterministicOnly?: boolean }
): Promise<TokenScanReport> {
  const startedAt = Date.now();
  const trimmed = mintAddress.trim();
  let mintPubkey: PublicKey;
  try {
    mintPubkey = new PublicKey(trimmed);
  } catch {
    throw new Error(
      "Invalid Solana Token Mint address. Please paste a valid base58 SPL or Token-2022 CA."
    );
  }

  const rpcUrl = options?.rpcUrl?.trim() || SOLANA_MAINNET_RPC;
  let connection = new Connection(rpcUrl, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
  });

  const [metadataPda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("metadata"),
      METAPLEX_METADATA_PROGRAM_ID.toBuffer(),
      mintPubkey.toBuffer(),
    ],
    METAPLEX_METADATA_PROGRAM_ID
  );

  let accountResults: (import("@solana/web3.js").AccountInfo<Buffer> | null)[];
  let slot = 0;

  try {
    [accountResults, slot] = await Promise.all([
      connection.getMultipleAccountsInfo([mintPubkey, metadataPda]),
      connection.getSlot().catch(() => 0),
    ]);
  } catch (primaryErr) {
    if (!options?.rpcUrl && rpcUrl !== FALLBACK_SOLANA_RPC) {
      connection = new Connection(FALLBACK_SOLANA_RPC, {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
      });
      [accountResults, slot] = await Promise.all([
        connection.getMultipleAccountsInfo([mintPubkey, metadataPda]),
        connection.getSlot().catch(() => 0),
      ]);
    } else {
      throw primaryErr;
    }
  }

  const mintAccountInfo = accountResults[0];
  const metadataAccountInfo = accountResults[1];

  if (!mintAccountInfo) {
    throw new Error(
      `Account ${trimmed} was not found on Solana Mainnet (it may not exist yet or lives on Devnet).`
    );
  }

  const ownerStr = mintAccountInfo.owner.toBase58();
  const splStandard = TOKEN_PROGRAM_ID.toBase58();
  const spl2022 = TOKEN_2022_PROGRAM_ID.toBase58();

  if (ownerStr !== splStandard && ownerStr !== spl2022) {
    throw new NonMintAccountError(trimmed, ownerStr);
  }

  const programId = ownerStr === spl2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const unpackedMint = unpackMint(mintPubkey, mintAccountInfo, programId);
  const metadata = parseMetaplexMetadataNameSymbol(metadataAccountInfo?.data);

  if (ownerStr === spl2022 && (!metadata.name || !metadata.symbol)) {
    try {
      const extMeta = await getTokenMetadata(
        connection,
        mintPubkey,
        "confirmed",
        TOKEN_2022_PROGRAM_ID
      );
      if (extMeta) {
        metadata.name = metadata.name || extMeta.name?.trim() || null;
        metadata.symbol = metadata.symbol || extMeta.symbol?.trim() || null;
      }
    } catch {
      // Optional Token-2022 embedded metadata
    }
  }

  const [largest, indexed] = await Promise.all([
    Promise.race([
      connection.getTokenLargestAccounts(mintPubkey),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 2200)),
    ]).catch(() => null),
    options?.indexedReport ?? getRugCheckReport(trimmed),
  ]);
  const poolAccounts = indexedPoolAccounts(indexed, trimmed);
  let rows: HolderAccount[] = [];
  let source: HolderSnapshot["source"] = "rpc";
  let holderSlot: number | null = largest?.context.slot ?? null;
  let supplyAtObservation: HolderSnapshot["supplyAtObservation"];
  let holderKeys: PublicKey[] = largest?.value.length
    ? largest.value.map(entry => entry.address)
    : [];

  if (!holderKeys.length) {
    const dasUrl = resolveDasRpcUrl(rpcUrl);
    if (dasUrl) {
      const dasHolders = await fetchDasTokenAccounts({
        rpcUrl: dasUrl,
        mint: trimmed,
        limit: 20,
      });
      if (dasHolders?.length) {
        const sorted = dasHolders
          .filter(h => typeof h.address === "string")
          .sort((a, b) => Number(b.amount ?? 0) - Number(a.amount ?? 0))
          .slice(0, 20);
        for (const h of sorted) {
          try {
            holderKeys.push(new PublicKey(h.address!));
          } catch {
            // Skip invalid DAS address entries.
          }
        }
      }
    }
  }

  if (holderKeys.length) {
    // Read balances, owners and the supply denominator from one bank.
    const bank = await Promise.race([
      connection.getMultipleAccountsInfoAndContext(
        [mintPubkey, ...holderKeys],
        largest?.context.slot
          ? { commitment: "confirmed", minContextSlot: largest.context.slot }
          : { commitment: "confirmed" }
      ),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 3000)),
    ]).catch(() => null);
    // An account can close or change program between the two requests. Keep
    // the full raw ranking if decoding this observation is incomplete.
    if (bank?.value[0]) {
      try {
        const bankMint = unpackMint(mintPubkey, bank.value[0], programId);
        rows = holderKeys.map((key, i) => {
          const account = unpackAccount(key, bank.value[i + 1], programId);
          if (!account.mint.equals(mintPubkey)) throw new Error("Holder mint changed");
          return {
            address: key.toBase58(), owner: account.owner.toBase58(),
            uiAmount: Number(account.amount) / 10 ** bankMint.decimals,
            pctOfSupply: bankMint.supply > 0n ? Number(account.amount) / Number(bankMint.supply) * 100 : 0,
          };
        });
        holderSlot = bank.context.slot;
        supplyAtObservation = { raw: bankMint.supply.toString(), decimals: bankMint.decimals };
      } catch {
        rows = [];
      }
    }
    if (!rows.length && largest?.value.length) {
      rows = largest.value.map(entry => ({
        address: entry.address.toBase58(),
        uiAmount: Number(entry.amount) / 10 ** unpackedMint.decimals,
        pctOfSupply: unpackedMint.supply > 0n ? Number(entry.amount) / Number(unpackedMint.supply) * 100 : 0,
      }));
    }
  }
  if ((!rows.length || rows.some(row => !row.owner)) && indexed?.topHolders?.length) {
    const holders = indexed.topHolders;
    const uniqueAccounts = new Set(holders.map(h => h.address)).size === holders.length;
    const plausibleTotal = holders.reduce((sum, h) => sum + (h.pct ?? 0), 0) <= 100.01;
    if (uniqueAccounts && plausibleTotal && holders.every(h => h.address && h.owner && Number.isFinite(h.pct) && h.pct! >= 0 && h.pct! <= 100)) {
      rows = holders.map(h => ({
        address: h.address!, owner: h.owner!, pctOfSupply: h.pct!,
        uiAmount: indexedHolderAmount(h, unpackedMint.decimals),
      }));
      source = "indexer";
      holderSlot = null; // The indexer does not provide an observation slot.
    }
  }
  const markets = (indexed?.markets ?? []).flatMap(m => m.pubkey ? [m.pubkey] : []);
  const vaults = await readHolderVaults(connection, mintPubkey, programId, rows, holderSlot, markets);
  for (const pool of vaults.pools) poolAccounts.add(pool);
  const holderData = rankHolderAccounts(rows, source, holderSlot, poolAccounts, vaults.staking, vaults.labels);
  if (supplyAtObservation) holderData.snapshot.supplyAtObservation = supplyAtObservation;

  const report = analyzeMintState({
    mint: unpackedMint,
    programOwner: ownerStr,
    holderData,
    slot,
    metadata,
    latencyMs: Date.now() - startedAt,
  });

  if (options?.deterministicOnly) return report;

  const apiKey =
    options?.veniceApiKey?.trim() || process.env.VENICE_API_KEY?.trim() || "";
  if (apiKey) {
    try {
      const res = await fetch(`${VENICE_API_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(14_000),
        cache: "no-store",
        body: JSON.stringify({
          model: DEFAULT_VENICE_MODEL,
          temperature: 0.1,
          max_tokens: 500,
          venice_parameters: VENICE_ANSWER_ONLY,
          messages: [
            {
              role: "system",
              content:
                "You are SolShield Token Auditor running on Venice AI zero-retention inference. Summarize the on-chain risk of this Solana token in 1-2 crisp, objective sentences for traders. Mention Mint/Freeze authorities, Token-2022 hooks/fees if any, and top holder concentration. If verifiedCanonicalIssuer is provided, state clearly that it matches the official canonical mint address and any active issuer/compliance authorities are expected (not rug-pull risk)." + responseLanguageInstruction(options?.lang),
            },
            {
              role: "user",
              content: JSON.stringify({
                mint: report.mintAddress,
                name: report.name,
                symbol: report.symbol,
                tokenProgram: report.tokenProgram,
                verifiedCanonicalIssuer: report.verifiedAsset
                  ? `${report.verifiedAsset.issuer} (${report.verifiedAsset.category})`
                  : null,
                custodialIssuerAuthorities:
                  report.verifiedAsset?.custodialIssuerAuthorities ?? false,
                mintAuthorityRevoked: report.mintAuthority === null,
                freezeAuthorityRevoked: report.freezeAuthority === null,
                extensions: report.extensions,
                transferFeeBps: report.transferFeeBps,
                permanentDelegate: report.permanentDelegate,
                transferHookProgramId: report.transferHookProgramId,
                transferHookCanBeAddedLaterBy: report.transferHookProgramId ? null : report.transferHookAuthority ?? null,
                top5SampledWalletsPct: report.holderSnapshot?.walletTop5Pct,
                knownPoolVaultsPct: report.holderSnapshot?.poolPct,
                riskScore: report.riskScore,
                classification: report.classification,
              }),
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const summary = data?.choices?.[0]?.message?.content?.trim();
      if (!summary) throw new Error(describeVeniceReply(data));
      report.executiveSummary = summary;
      report.summaryLanguage = options?.lang ?? "en";
      report.inferenceMode = "venice-live-api";
      report.privacyAttestation = `Verified via Solana Mainnet RPC + Venice AI Zero-Retention Inference (\`${
        data?.model || DEFAULT_VENICE_MODEL
      }\`).`;
    } catch (error) {
      // Deterministic summary already populated
      warnVeniceFallback("token scanner", error);
    }
  }

  return report;
}
