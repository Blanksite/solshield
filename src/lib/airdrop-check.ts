import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { evaluateDomainSafety, type DomainEvaluation } from "./domain-guard";
import { claimTransaction, publicClaimUrl } from "./airdrop-action";
import { analyzeBase64Transaction, type DeterministicSimulationReport } from "./solana-parser";
import { simulateSolanaTransactionRpc } from "./tx-simulator";
import { displayUnits, type ClaimEffects } from "./airdrop-effects";

const EXAMPLE_ACCOUNT = "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV";
const TOKENS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);

export interface AirdropResult {
  status: "link-only" | "unverified" | "partial" | "simulated";
  domain?: Pick<DomainEvaluation, "hostname" | "status" | "closestVerifiedBrand">;
  note: string;
  network?: string;
  evm?: { events: string[]; gasUsed?: string };
  wallet?: string;
  perspective?: "example" | "provided" | "fee-payer";
  warnings: string[];
  effects?: ClaimEffects;
}

function claimWarnings(report: DeterministicSimulationReport, wallet: string): string[] {
  const warnings = new Set<string>();
  for (const ix of report.instructions) {
    const data = Buffer.from(ix.dataHex, "hex");
    const account = (index: number) => ix.accounts[index]?.pubkey;
    if (ix.programId === "11111111111111111111111111111111" && data.length >= 12 &&
        data.readUInt32LE(0) === 2 && account(0) === wallet && account(1) !== wallet && data.readBigUInt64LE(4) > 0n) {
      warnings.add("This instruction requests a transfer of " + displayUnits(data.readBigUInt64LE(4), 9) + " SOL to " + account(1) + ".");
    }
    if (!TOKENS.has(ix.programId)) continue;
    const tag = data[0];
    if ((tag === 4 || tag === 13) && account(tag === 4 ? 2 : 3) === wallet && data.length >= (tag === 4 ? 9 : 10)) {
      const amount = data.readBigUInt64LE(1);
      const label = tag === 13 ? displayUnits(amount, data[9]) + " token" : amount + " base units of the token";
      warnings.add("This instruction gives " + account(tag === 4 ? 1 : 2) + " permission to move up to " + label + ".");
    }
    if (tag === 6 && account(1) === wallet) warnings.add("This instruction changes authority over a Solana account.");
    if ([3, 12, 8, 15].includes(tag) && account(tag === 12 ? 3 : 2) === wallet) {
      warnings.add(tag === 8 || tag === 15 ? "This instruction burns tokens." : "This instruction requests a token transfer authorized by this address.");
    }
  }
  return Array.from(warnings);
}

export function parseClaimInput(body: unknown) {
  const fields = body as { input?: unknown; wallet?: unknown; kind?: unknown } | null;
  if (fields?.kind !== "link" && fields?.kind !== "transaction") throw new Error("Choose a link or unsigned transaction.");
  if (typeof fields.input !== "string" || !fields.input.trim() || fields.input.length > 2048) throw new Error("Enter a link or transaction of up to 2,048 characters.");
  let wallet: string | undefined;
  if (fields.wallet !== undefined && fields.wallet !== "") {
    if (typeof fields.wallet !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(fields.wallet)) throw new Error("Enter a valid public Solana address.");
    try { wallet = new PublicKey(fields.wallet).toBase58(); } catch { throw new Error("Enter a valid public Solana address."); }
  }
  return { kind: fields.kind, input: fields.input.trim(), wallet } as const;
}

export async function checkAirdrop(input: ReturnType<typeof parseClaimInput>,
  deps = { claimTransaction, simulate: simulateSolanaTransactionRpc }): Promise<AirdropResult> {
  let domain: AirdropResult["domain"];
  let tx = input.input;
  let perspective: AirdropResult["perspective"] = input.wallet ? "provided" : "fee-payer";
  if (input.kind === "link") {
    const page = publicClaimUrl(input.input);
    const { hostname, status, closestVerifiedBrand } = evaluateDomainSafety(page.hostname);
    domain = { hostname, status, closestVerifiedBrand };
    if (status === "TYPOSQUAT_CRITICAL") {
      return { status: "link-only", domain, warnings: [], note: "This domain has phishing indicators. SolShield stopped before contacting the site." };
    }
    const action = await deps.claimTransaction(page, input.wallet ?? EXAMPLE_ACCOUNT);
    if (!action.tx) return { status: "link-only", domain, warnings: [], note: action.note! };
    perspective = input.wallet ? "provided" : "example";
    tx = action.tx;
  }

  let report: DeterministicSimulationReport;
  try {
    if (tx.length > 1644 || !/^[A-Za-z0-9+/]+={0,2}$/.test(tx)) throw new Error();
    const bytes = Buffer.from(tx, "base64");
    if (bytes.length > 1232 || bytes.toString("base64").replace(/=+$/, "") !== tx.replace(/=+$/, "")) throw new Error();
    const decoded = VersionedTransaction.deserialize(bytes);
    if (!decoded.message.header.numRequiredSignatures || !Buffer.from(decoded.serialize()).equals(bytes)) throw new Error();
    // RPC simulation only needs the message. Drop any existing signatures before sharing it.
    for (const signature of decoded.signatures) signature.fill(0);
    tx = Buffer.from(decoded.serialize()).toString("base64");
    report = analyzeBase64Transaction(tx);
  } catch {
    if (!domain) throw new Error("Invalid Solana Base64. Paste the full serialized transaction.");
    return { status: "unverified", domain, warnings: [], note: "The provider returned an unreadable transaction." };
  }
  const wallet = input.wallet ?? (perspective === "example" ? EXAMPLE_ACCOUNT : report.feePayer);
  const warnings = claimWarnings(report, wallet);
  const rpc = await deps.simulate(tx, { network: "mainnet", claimWallet: wallet, inspectTokens: false });
  const base = { wallet, perspective, domain, warnings };
  if (rpc.status !== "SIMULATED_OK" || !rpc.claimEffects) {
    return { ...base, status: "unverified", note: rpc.status === "SIMULATED_ERROR"
      ? "The transaction failed during mainnet simulation. Balance changes could not be verified."
      : "The RPC did not return a usable simulation. Try again before claiming." };
  }
  const effects = rpc.claimEffects;
  if (effects.effects.some(e => e.kind === "delegate" || e.kind === "owner")) warnings.push("The simulation shows a change to token permissions or ownership.");
  if (effects.effects.some(e => e.kind === "balance" && e.asset !== "SOL" && e.amount?.startsWith("-"))) warnings.push("The inspected address would lose tokens.");
  const sol = effects.effects.find(e => e.kind === "balance" && e.asset === "SOL");
  if (sol?.amount?.startsWith("-")) {
    const raw = -BigInt(sol.rawAmount!);
    if (!effects.feePaidByWallet || effects.feeLamports === null || raw > BigInt(effects.feeLamports)) {
      warnings.push("The SOL balance would decrease. Review network fees, new account funding, and transfer destinations.");
    }
  }
  return { ...base, effects, status: effects.partial ? "partial" : "simulated", note: effects.partial
    ? "Some accounts or balances could not be checked. Only observed effects are shown."
    : "This preview applies to this transaction at the time of the check. Recheck if the site builds a new transaction." };
}

