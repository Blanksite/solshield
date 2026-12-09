import { Buffer } from "buffer";
import bs58 from "bs58";
import { displayUnits } from "./airdrop-effects";
import type { DecodedInstructionInfo, DeterministicSimulationReport } from "./solana-parser";
import type { RpcTxSimulationReport } from "./tx-simulator";

const tokenPrograms = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);
const addressPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const authorityKinds = ["mint", "freeze", "owner", "close"] as const;

type Movement = {
  direction: "OUT" | "IN";
  amount: string;
  asset: string;
  address?: string;
};

type RequestedTransfer = {
  amount: string;
  asset?: string;
  from?: string;
  to?: string;
  rawUnits?: boolean;
};

type Permission = {
  kind: "grant" | "revoke" | "authority" | "close";
  account?: string;
  target?: string;
  asset?: string;
  amount?: string;
  rawUnits?: boolean;
  authority?: (typeof authorityKinds)[number];
  removed?: boolean;
  simulated?: boolean;
};

function knownAddress(address: string | undefined) {
  return address && addressPattern.test(address) ? address : undefined;
}

function readTransfers(instructions: DecodedInstructionInfo[]) {
  const transfers: RequestedTransfer[] = [];
  for (const instruction of instructions) {
    const data = Buffer.from(instruction.dataHex, "hex");
    const from = knownAddress(instruction.accounts[0]?.pubkey);
    if (instruction.programId === "11111111111111111111111111111111" && data.length >= 12 &&
        ["System::Transfer", "System::TransferWithSeed"].includes(instruction.instructionName)) {
      const toIndex = instruction.instructionName === "System::Transfer" ? 1 : 2;
      transfers.push({
        from, to: knownAddress(instruction.accounts[toIndex]?.pubkey),
        amount: displayUnits(data.readBigUInt64LE(4), 9), asset: "SOL",
      });
    } else if (tokenPrograms.has(instruction.programId)) {
      const checked = data[0] === 12 && data.length === 10;
      if (!checked && !(data[0] === 3 && data.length === 9)) continue;
      transfers.push({
        from, to: knownAddress(instruction.accounts[checked ? 2 : 1]?.pubkey),
        amount: displayUnits(data.readBigUInt64LE(1), checked ? data[9] : 0),
        asset: checked ? knownAddress(instruction.accounts[1]?.pubkey) : undefined,
        rawUnits: !checked,
      });
    }
  }
  return transfers;
}

function readPermissions(instructions: DecodedInstructionInfo[]) {
  const permissions: Permission[] = [];
  for (const instruction of instructions) {
    if (!tokenPrograms.has(instruction.programId)) continue;
    const data = Buffer.from(instruction.dataHex, "hex");
    const account = knownAddress(instruction.accounts[0]?.pubkey);
    const tag = data[0];
    if (tag === 4 || tag === 13) {
      const checked = tag === 13;
      permissions.push({
        kind: "grant", account,
        target: knownAddress(instruction.accounts[checked ? 2 : 1]?.pubkey),
        asset: checked ? knownAddress(instruction.accounts[1]?.pubkey) : undefined,
        amount: data.length === (checked ? 10 : 9)
          ? displayUnits(data.readBigUInt64LE(1), checked ? data[9] : 0)
          : undefined,
        rawUnits: !checked,
      });
    } else if (tag === 5) {
      permissions.push({ kind: "revoke", account });
    } else if (tag === 6) {
      permissions.push({
        kind: "authority", account, authority: authorityKinds[data[1]],
        target: data[2] === 1 && data.length === 35 ? bs58.encode(data.subarray(3)) : undefined,
        removed: data[2] === 0,
      });
    } else if (tag === 9) {
      permissions.push({ kind: "close", account, target: knownAddress(instruction.accounts[1]?.pubkey) });
    }
  }
  return permissions;
}

export function getTransactionEffectPreview(
  report: DeterministicSimulationReport,
  rpc: RpcTxSimulationReport | null,
  signer: string,
) {
  const wallet = knownAddress(signer || report.feePayer);
  const observed = rpc?.status === "SIMULATED_OK" && rpc.claimEffects?.wallet === wallet
    ? rpc.claimEffects : undefined;
  const movements: Movement[] = [];
  const permissions = readPermissions(report.instructions);
  const transfers = readTransfers(report.instructions);

  if (observed) {
    for (const effect of observed.effects) {
      if (effect.kind === "balance" && effect.amount && effect.asset) {
        const outgoing = effect.amount.startsWith("-");
        movements.push({
          direction: outgoing ? "OUT" : "IN",
          amount: outgoing ? effect.amount.slice(1) : effect.amount,
          asset: effect.asset,
          address: effect.account,
        });
      }
      if (effect.kind === "delegate" || effect.kind === "owner") {
        const kind = effect.kind === "delegate" ? "grant" : "authority";
        const decoded = permissions.find((change) => change.kind === kind &&
          change.account === effect.account && change.target === effect.target &&
          (kind === "grant" ? !change.rawUnits && change.amount === effect.amount : change.authority === "owner"));
        if (decoded) {
          decoded.simulated = true;
          decoded.asset ??= effect.asset;
        } else {
          permissions.push({
            kind, account: effect.account, target: effect.target, amount: effect.amount,
            asset: effect.asset, authority: effect.kind === "owner" ? "owner" : undefined,
            simulated: true,
          });
        }
      }
    }
  } else if (wallet) {
    for (const { from, to, asset, amount } of transfers) {
      if (asset !== "SOL" || amount === "0" || from === to || (wallet !== from && wallet !== to)) continue;
      movements.push({
        direction: from === wallet ? "OUT" : "IN",
        amount,
        asset: "SOL",
        address: from === wallet ? to : from,
      });
    }
  }

  return {
    wallet,
    feePayer: knownAddress(report.feePayer),
    fee: observed?.feeLamports == null ? null : displayUnits(BigInt(observed.feeLamports), 9),
    movements,
    transfers,
    permissions,
    simulated: Boolean(observed),
    partial: !observed || observed.partial || report.hasUnverifiedTransferHook ||
      Boolean(rpc?.hiddenCpiPrograms.length) ||
      report.instructions.some((ix) => !ix.isVerifiedProgram ||
        ix.accounts.some((account) => !knownAddress(account.pubkey))),
  };
}
