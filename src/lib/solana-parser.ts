import { Buffer } from "buffer";
import {
  PublicKey,
  TransactionInstruction,
  SystemProgram,
  SystemInstruction,
} from "@solana/web3.js";
import { decodeSolanaTransaction } from "./solana-tx-codec";

export interface DecodedInstructionInfo {
  index: number;
  programId: string;
  programName: string;
  isVerifiedProgram: boolean;
  instructionName: string;
  accounts: {
    pubkey: string;
    isSigner: boolean;
    isWritable: boolean;
    role?: string;
  }[];
  dataHex: string;
  warnings: string[];
}

export const ESTIMATED_SIGNATURE_FEE_LAMPORTS = 5000;

export interface BalanceDelta {
  asset: string;
  mint: string;
  deltaUiAmount: number;
  direction: "IN" | "OUT";
  isToken2022?: boolean;
}

export interface ThreatFlag {
  code:
    | "OWNER_AUTHORITY_HIJACK"
    | "UNLIMITED_DELEGATE_APPROVAL"
    | "TOKEN_2022_PERMANENT_DELEGATE"
    | "TOKEN_2022_UNVERIFIED_TRANSFER_HOOK"
    | "UNKNOWN_EXTERNAL_PROGRAM"
    | "SOL_DRAIN_TRANSFER"
    | "INCOMPLETE_NATIVE_SPEND"
    | "BLINK_ENDPOINT_UNVERIFIED"
    | "LEANSOL_RPC_SPOOF_OR_OWNER_HIJACK";
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  description: string;
  instructionIndex?: number;
}

export interface DeterministicSimulationReport {
  sourceType: "BASE64_TX" | "BLINK_URL" | "INTENT_BUILD" | "TEST_FIXTURE";
  feePayer: string;
  recentBlockhash: string;
  instructions: DecodedInstructionInfo[];
  balanceDeltas: BalanceDelta[];
  threatFlags: ThreatFlag[];
  deterministicRiskScore: number;
  deterministicClassification: "SAFE" | "WARNING" | "CRITICAL";
  hasUnverifiedTransferHook: boolean;
  estimatedSpendLamports: number;
}

/**
 * Curated registry of verified Solana mainnet/devnet programs.
 */
export const KNOWN_SOLANA_PROGRAMS: Record<
  string,
  { name: string; verified: boolean; category: string }
> = {
  "11111111111111111111111111111111": {
    name: "System Program",
    verified: true,
    category: "Core",
  },
  ComputeBudget111111111111111111111111111111: {
    name: "Compute Budget Program",
    verified: true,
    category: "Core",
  },
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: {
    name: "SPL Token Program",
    verified: true,
    category: "Token",
  },
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: {
    name: "SPL Token-2022 (Token Extensions)",
    verified: true,
    category: "Token-2022",
  },
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: {
    name: "Associated Token Account Program",
    verified: true,
    category: "Core",
  },
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: {
    name: "Jupiter v6 Aggregator",
    verified: true,
    category: "DeFi",
  },
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": {
    name: "Raydium Liquidity Pool V4",
    verified: true,
    category: "DeFi",
  },
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: {
    name: "SPL Memo Program",
    verified: true,
    category: "Utility",
  },
  ByiifxwsDxRwMDiZU7TYceFsxT9XawGqffS5oTocwHE4: {
    name: "SolShield Policy Guard Program (Anchor)",
    verified: true,
    category: "Security",
  },
};

const TRANSFER_FEE_INSTRUCTIONS = ["InitializeTransferFeeConfig", "TransferCheckedWithFee", "WithdrawWithheldTokensFromMint", "WithdrawWithheldTokensFromAccounts", "HarvestWithheldTokensToMint", "SetTransferFee"];

/**
 * Names the hook only when it is certain: wallets put the hook program second to last and its list of accounts last,
 * and the address of that list follows from the mint and the program. Without a list, the program stands alone.
 */
function hookProgram(mint: string | undefined, extra: string[]): string | null {
  if (extra.length === 1) return extra[0];
  const [program, list] = extra.slice(-2);
  try {
    const seeds = [Buffer.from("extra-account-metas"), new PublicKey(mint ?? "").toBuffer()];
    return PublicKey.findProgramAddressSync(seeds, new PublicKey(program))[0].toBase58() === list ? program : null;
  } catch {
    // An account from a lookup table has no address here.
    return null;
  }
}

/**
 * Decodes an SPL Token or Token-2022 instruction tag (first byte) into human-readable form
 * and detects high-risk authority / delegate / extension operations.
 */
function inspectSplTokenInstruction(
  programId: string,
  data: Uint8Array,
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[],
  ixIndex: number
): {
  instructionName: string;
  warnings: string[];
  threats: ThreatFlag[];
  hasUnverifiedTransferHook: boolean;
} {
  const warnings: string[] = [];
  const threats: ThreatFlag[] = [];
  let hasUnverifiedTransferHook = false;
  const isToken2022 =
    programId === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

  if (data.length === 0) {
    return {
      instructionName: "UnknownEmptyTokenInstruction",
      warnings,
      threats,
      hasUnverifiedTransferHook,
    };
  }

  const tag = data[0];

  function flagHook(severity: ThreatFlag["severity"], title: string, warning: string, description: string) {
    hasUnverifiedTransferHook = true;
    warnings.push(warning);
    threats.push({ code: "TOKEN_2022_UNVERIFIED_TRANSFER_HOOK", severity, title, description, instructionIndex: ixIndex });
  }

  /** Whatever follows source, mint, destination and authority is there for a hook. The order proves nothing, because Token-2022 looks the hook up by address. */
  function inspectHookAccounts(ixName: string) {
    const extra = accounts.slice(4);
    // Co-signers of a multisig stand here too. A multisig never signs itself, so next to an owner who signs, a signer is no excuse.
    const suspects = accounts[3]?.isSigner ? extra : extra.filter(account => !account.isSigner);
    if (!suspects.length) return;
    const program = hookProgram(accounts[1]?.pubkey, suspects.map(account => account.pubkey));
    flagHook("CRITICAL", "Unverified Token-2022 Transfer Hook CPI",
      program ? `Token-2022 ${ixName} invokes unverified TransferHook program (${program}).`
        : `Token-2022 ${ixName} carries ${suspects.length} extra account${suspects.length === 1 ? "" : "s"} for a TransferHook program we could not name.`,
      "This Token-2022 transfer executes custom third-party hook code during transfer, which can block sales (honeypot) or manipulate state.");
  }

  switch (tag) {
    case 3:
    case 12: {
      // Transfer (3) or TransferChecked (12). Token-2022 refuses a plain Transfer of a token with a hook
      // (MintRequiredForTransfer), so what follows its three accounts can only be co-signers.
      const ixName = tag === 12 ? "TransferChecked" : "Transfer";
      if (isToken2022 && tag === 12) inspectHookAccounts(ixName);
      return {
        instructionName: isToken2022 ? `Token2022::${ixName}` : `SPL::${ixName}`,
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };
    }

    case 26: {
      // TransferFeeExtension. TransferCheckedWithFee (1) runs the same hook as TransferChecked, with the same four accounts first.
      if (!isToken2022) break;
      const ixName = TRANSFER_FEE_INSTRUCTIONS[data[1]] ?? `TransferFeeExtension(${data[1] ?? "unknown"})`;
      if (data[1] === 1) inspectHookAccounts(ixName);
      return { instructionName: `Token2022::${ixName}`, warnings, threats, hasUnverifiedTransferHook };
    }

    case 36: {
      // TransferHookExtension: Initialize (0) holds an authority and a program, Update (1) only the new program.
      if (!isToken2022) break;
      const ixName = data[1] === 0 ? "InitializeTransferHook" : data[1] === 1 ? "UpdateTransferHook" : `TransferHookExtension(${data[1] ?? "unknown"})`;
      const start = data[1] === 0 ? 34 : 2, program = data.slice(start, start + 32);
      if (data[1] === 0 || data[1] === 1) {
        const cut = program.length < 32;
        if (cut || program.some(byte => byte !== 0)) {
          const name = cut ? "a program we could not read" : new PublicKey(program).toBase58();
          flagHook("HIGH", "Token-2022 Transfer Hook Is Being Set",
            `Sets ${name} to run on every transfer of this token.`,
            "This instruction puts custom code on a token. From then on that code runs every time the token moves, and it can block a sale.");
        }
      }
      return { instructionName: `Token2022::${ixName}`, warnings, threats, hasUnverifiedTransferHook };
    }

    case 4:
    case 13: {
      // Approve (4) or ApproveChecked (13)
      const delegateAccount = accounts[tag === 13 ? 2 : 1]?.pubkey ?? "UnknownDelegate";
      warnings.push(
        `Grants token spending allowance (Delegate) to ${delegateAccount}.`
      );
      threats.push({
        code: "UNLIMITED_DELEGATE_APPROVAL",
        severity: "HIGH",
        title: "Token Delegate Allowance Approval",
        description: `Approves external account (${delegateAccount.slice(0, 8)}...) to spend tokens from your token account without requiring your future signature.`,
        instructionIndex: ixIndex,
      });
      return {
        instructionName:
          tag === 13 ? "ApproveChecked (Delegate)" : "Approve (Delegate)",
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };
    }

    case 6: {
      // SetAuthority (6) — #1 most dangerous silent wallet drainer vector on Solana
      const authorityTypeByte = data[1] ?? 255;
      const authorityTypeNames: Record<number, string> = {
        0: "MintTokens",
        1: "FreezeAccount",
        2: "AccountOwner",
        3: "CloseAccount",
      };
      const authType =
        authorityTypeNames[authorityTypeByte] ?? `Type(${authorityTypeByte})`;
      warnings.push(
        `CRITICAL: Reassigns ${authType} authority of your account to another address!`
      );
      threats.push({
        code: "OWNER_AUTHORITY_HIJACK",
        severity: "CRITICAL",
        title: `Silent Account Authority Hijack (SetAuthority::${authType})`,
        description:
          "This instruction permanently transfers ownership/control of your token account to an external attacker address. Classic Solana wallet drainer pattern.",
        instructionIndex: ixIndex,
      });
      return {
        instructionName: `SetAuthority (${authType})`,
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };
    }

    case 35: {
      // Token-2022 PermanentDelegate extension initialization / invocation
      warnings.push(
        "Token-2022 PermanentDelegate extension detected: issuer can transfer or burn tokens from any holder at any time."
      );
      threats.push({
        code: "TOKEN_2022_PERMANENT_DELEGATE",
        severity: "CRITICAL",
        title: "Token-2022 Permanent Delegate Active",
        description:
          "The token mint configures a Permanent Delegate authority capable of seizing or burning tokens from your wallet unconditionally.",
        instructionIndex: ixIndex,
      });
      return {
        instructionName: "Token2022::PermanentDelegateExtension",
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };
    }

    case 5:
      return {
        instructionName: isToken2022
          ? "Token2022::RevokeDelegate"
          : "SPL::RevokeDelegate",
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };

    case 8:
    case 15: {
      const ixName = tag === 15 ? "BurnChecked" : "Burn";
      return {
        instructionName: isToken2022 ? `Token2022::${ixName}` : `SPL::${ixName}`,
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };
    }

    case 9:
      return {
        instructionName: isToken2022
          ? "Token2022::CloseAccount"
          : "SPL::CloseAccount",
        warnings,
        threats,
        hasUnverifiedTransferHook,
      };

  }
  return {
    instructionName: isToken2022
      ? `Token2022::Instruction(tag=${tag})`
      : `SPL::Instruction(tag=${tag})`,
    warnings,
    threats,
    hasUnverifiedTransferHook,
  };
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof globalThis.atob === "function") {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(base64, "base64"));
}

function uint8ArrayToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Decodes a Base64-encoded Solana transaction (Legacy, Versioned V0, or Agave v4.5 txv1)
 * and runs deterministic threat analysis.
 */
export function analyzeBase64Transaction(
  base64Payload: string
): DeterministicSimulationReport {
  const cleaned = base64Payload.trim();
  const buffer = base64ToUint8Array(cleaned);

  if (buffer.length < 32) {
    throw new Error(
      "Invalid transaction payload: Base64 buffer is too short to be a valid Solana transaction."
    );
  }

  const instructions: DecodedInstructionInfo[] = [];
  const threatFlags: ThreatFlag[] = [];
  const balanceDeltas: BalanceDelta[] = [];
  let feePayer = "UnknownFeePayer";
  let recentBlockhash = "UnknownBlockhash";
  let hasUnverifiedTransferHook = false;
  let estimatedSpendLamports = ESTIMATED_SIGNATURE_FEE_LAMPORTS;

  function incompleteSpend(idx: number, warnings: string[], description: string) {
    warnings.push(description);
    threatFlags.push({
      code: "INCOMPLETE_NATIVE_SPEND", severity: "MEDIUM",
      title: "Native spend review is incomplete", description, instructionIndex: idx,
    });
  }

  function inspectSystem(data: Uint8Array, accounts: DecodedInstructionInfo["accounts"], idx: number, warnings: string[]) {
    try {
      const ix = new TransactionInstruction({ programId: SystemProgram.programId, keys: [], data: Buffer.from(data) });
      const name = SystemInstruction.decodeInstructionType(ix);
      let lamports: number | undefined;
      if (name === "CreateWithSeed") {
        ix.keys = accounts.map(a => ({ ...a, pubkey: new PublicKey(a.pubkey) }));
        lamports = SystemInstruction.decodeCreateWithSeed(ix).lamports;
      } else if (["Transfer", "TransferWithSeed", "Create", "WithdrawNonceAccount"].includes(name)) {
        // The u64 amount follows the u32 instruction tag, independent of account lookup tables.
        lamports = Number(ix.data.readBigUInt64LE(4));
      }
      if (lamports !== undefined) {
        if (lamports < 0 || !Number.isSafeInteger(estimatedSpendLamports + lamports)) {
          throw new Error("Unrepresentable lamport amount");
        }
        estimatedSpendLamports += lamports;
        const amount = lamports / 1e9;
        const recipient = accounts[name === "TransferWithSeed" ? 2 : 1]?.pubkey;
        balanceDeltas.push({
          asset: "SOL", mint: "So11111111111111111111111111111111111111112",
          deltaUiAmount: -amount, direction: "OUT",
        });
        if (!recipient || recipient.startsWith("ALT_Account_")) {
          incompleteSpend(idx, warnings, "The SOL amount is decoded, but the destination account is unresolved.");
        }
        if ((name === "Transfer" || name === "TransferWithSeed") && amount >= 5) {
          const description = `Transfers ${amount.toFixed(4)} SOL to ${recipient ?? "an unresolved recipient"}.`;
          warnings.push(description);
          threatFlags.push({
            code: "SOL_DRAIN_TRANSFER", severity: "HIGH", title: `Direct Native SOL Transfer (${amount.toFixed(2)} SOL)`,
            description, instructionIndex: idx,
          });
        }
      }
      if (name === "Assign" || name === "AssignWithSeed") {
        const targetAccount = accounts[0]?.pubkey ?? "UnknownAccount";
        warnings.push(
          `CRITICAL: Reassigns account ownership of ${targetAccount} to an external program via System::${name}!`
        );
        threatFlags.push({
          code: "OWNER_AUTHORITY_HIJACK",
          severity: "CRITICAL",
          title: `Silent Account Ownership Reassignment (System::${name})`,
          description:
            "Reassigns account ownership away from System Program to another program ID, permanently forfeiting normal wallet transfer authority.",
          instructionIndex: idx,
        });
      }
      return `System::${name}`;
    } catch {
      incompleteSpend(idx, warnings, "The system instruction could not be fully decoded. Its spend is unverified.");
      return "System::UnverifiedInstruction";
    }
  }

  const decoded = decodeSolanaTransaction(buffer);
  const staticKeys = decoded.staticAccounts;
  feePayer = decoded.feePayer ?? "UnknownFeePayer";
  recentBlockhash = decoded.recentBlockhash || "UnknownBlockhash";
  const isLegacy = decoded.version === "legacy";

  decoded.instructions.forEach((cIx, idx) => {
    const programKey = staticKeys[cIx.programIdIndex];
    const programId = programKey ?? `UnresolvedProgram_${cIx.programIdIndex}`;
    const known = KNOWN_SOLANA_PROGRAMS[programId];
    const isVerified = Boolean(known?.verified);
    const programName = known?.name ?? "Unverified External Program";
    const warnings: string[] = [];
    let instructionName = isLegacy ? "CustomInstruction" : "VersionedInstruction";

    const accounts = cIx.accountIndices.map((keyIdx) => {
      const pubkey = staticKeys[keyIdx] ?? `ALT_Account_${keyIdx}`;
      return {
        pubkey,
        isSigner: decoded.isAccountSigner(keyIdx),
        isWritable: decoded.isAccountWritable(keyIdx),
      };
    });

    if (!programKey) {
      incompleteSpend(
        idx,
        warnings,
        "The program account could not be resolved. Native spend is unverified."
      );
    } else if (programId === SystemProgram.programId.toBase58()) {
      instructionName = inspectSystem(cIx.data, accounts, idx, warnings);
    } else if (
      programId === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" ||
      programId === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
    ) {
      const tokenInspect = inspectSplTokenInstruction(
        programId,
        cIx.data,
        accounts,
        idx
      );
      instructionName = tokenInspect.instructionName;
      warnings.push(...tokenInspect.warnings);
      threatFlags.push(...tokenInspect.threats);
      if (tokenInspect.hasUnverifiedTransferHook) {
        hasUnverifiedTransferHook = true;
      }
    } else if (programId === "ComputeBudget111111111111111111111111111111") {
      instructionName = isLegacy
        ? "ComputeBudget::SetComputeUnitPrice"
        : "ComputeBudget::Configure";
    } else if (programId === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL") {
      instructionName = "AssociatedToken::CreateIdempotent";
    } else if (programId === "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4") {
      instructionName = isLegacy ? "JupiterV6::SharedAccountsRoute" : "JupiterV6::Route";
    } else if (programId === "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr") {
      instructionName = "SPLMemo::Write";
    } else if (programId === "ByiifxwsDxRwMDiZU7TYceFsxT9XawGqffS5oTocwHE4") {
      instructionName = "SolShieldPolicy::VerifyAndRecordExecution";
    } else if (!isVerified) {
      const prefix = isLegacy
        ? `Instruction #${idx + 1} calls an unverified smart contract`
        : `${decoded.version === 1 ? "V1" : "V0"} Instruction #${idx + 1} invokes an unverified contract`;
      warnings.push(
        isLegacy
          ? `Invokes unverified external program ${programId}. Verify contract source before signing.`
          : `Invokes unverified program ${programId}.`
      );
      threatFlags.push({
        code: "UNKNOWN_EXTERNAL_PROGRAM",
        severity: "MEDIUM",
        title: "Unverified External Program Invocation",
        description: `${prefix} (${programId.slice(0, 10)}...)${isLegacy ? " not present in the SolShield trusted program registry." : "."}`,
        instructionIndex: idx,
      });
    }

    instructions.push({
      index: idx,
      programId,
      programName,
      isVerifiedProgram: isVerified,
      instructionName,
      accounts,
      dataHex: uint8ArrayToHex(cIx.data).slice(0, 70),
      warnings,
    });
  });

  const { score, classification } = calculateDeterministicScore(threatFlags);

  return {
    sourceType: "BASE64_TX",
    feePayer,
    recentBlockhash,
    instructions,
    balanceDeltas,
    threatFlags,
    deterministicRiskScore: score,
    deterministicClassification: classification,
    hasUnverifiedTransferHook,
    estimatedSpendLamports,
  };
}

/**
 * Computes a deterministic 0-100 risk score and classification from threat flags.
 */
export function calculateDeterministicScore(threats: ThreatFlag[]): {
  score: number;
  classification: "SAFE" | "WARNING" | "CRITICAL";
} {
  if (threats.length === 0) {
    return { score: 8, classification: "SAFE" };
  }

  let total = 10;
  for (const t of threats) {
    if (t.severity === "CRITICAL") total += 75;
    else if (t.severity === "HIGH") total += 45;
    else if (t.severity === "MEDIUM") total += 25;
    else total += 10;
  }

  const score = Math.min(99, total);
  const classification =
    score >= 70 ? "CRITICAL" : score >= 35 ? "WARNING" : "SAFE";

  return { score, classification };
}
