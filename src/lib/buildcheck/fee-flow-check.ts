import { PublicKey } from "@solana/web3.js";
import { pumpCurveForMint } from "../holder-vaults";
import { finalizedMainnetRpc } from "../rings-receipt";
import { mainnetSignature } from "../rings-receipt-input";
import { investigableBuildClaims } from "./claim-investigation";
import { nativeBalances, PUMP_FEES_PROGRAM, readBurn, readCurveBuy, units, type FeeReceipt } from "./fee-flow-receipts";
import { verifyFeePayouts } from "./pump-fee-payouts";
import { solanaTradingAddress } from "./solana-selling";
import type { BuildCheckReport, ClaimInvestigation, InvestigationStatus } from "./types";

type Signature = { signature: string; slot: number; err: unknown; confirmationStatus?: string };
export type FeeFlowRpc = (method: string, params: unknown[], signal?: AbortSignal) => Promise<unknown>;
interface Options { rpc?: FeeFlowRpc; now?: () => Date; signal?: AbortSignal }
const feesProgram = new PublicKey(PUMP_FEES_PROGRAM);
const historyLimit = 16, receiptsPerLeg = 4, maxAge = 7 * 86400;
const link = (signature: string) => "https://solscan.io/tx/" + signature;
const timestamp = (tx: FeeReceipt) => "slot " + tx.slot + (tx.blockTime ? " on " + new Date(tx.blockTime * 1000).toISOString() : "");

async function rpcResult(method: string, params: unknown[], signal?: AbortSignal) {
  const body = await finalizedMainnetRpc(method, params, signal);
  if (body.error) throw new Error("Finalized RPC unavailable");
  return body.result;
}

function validSignature(value: unknown): value is Signature {
  if (!value || typeof value !== "object") return false;
  const row = value as Signature;
  return typeof row.signature === "string" && mainnetSignature(row.signature) === row.signature &&
    Number.isSafeInteger(row.slot) && row.slot > 0 && row.confirmationStatus === "finalized" && "err" in row;
}

export async function checkFeeFlowClaim(report: BuildCheckReport, opts: Options = {}): Promise<ClaimInvestigation> {
  const checkedAt = (opts.now?.() ?? new Date()).toISOString();
  const steps: ClaimInvestigation["steps"] = [];
  const finish = (status: InvestigationStatus, summary: string): ClaimInvestigation => ({ claim: "fee-flow", status, summary, checkedAt, steps });
  const step = (label: string, status: InvestigationStatus, detail: string, url?: string) => {
    steps.push({ label, status, detail, ...(url ? { url } : {}) });
  };
  const mintString = report.chain?.mintAddress ?? report.target.mintAddress;
  if (!solanaTradingAddress(mintString) || report.target.chainFamily === "evm" || report.chain?.chainFamily === "evm" ||
    (report.target.mintAddress && report.target.mintAddress !== mintString)) {
    return finish("unsupported", "This check needs an unambiguous Solana mint.");
  }
  const subject = investigableBuildClaims(report).find(c => c.kind === "fee-flow");
  if (!subject) return finish("unsupported", "No project claim about using fees for buybacks and burns was identified.");
  const target = subject.feeSharePercent === undefined ? "The project does not specify a fee percentage." :
    "The project claims " + subject.feeSharePercent + "% of fees. Testing that share requires all eligible fees and spending over the stated period.";
  step("Claim and coverage", "unverified", target + " This sample follows one mint-specific payout and one recipient, up to seven days and four later receipts per leg.", subject.url);
  const mint = new PublicKey(mintString), curve = pumpCurveForMint(mint).toBase58();
  const config = PublicKey.findProgramAddressSync([Buffer.from("sharing-config"), mint.toBuffer()], feesProgram)[0].toBase58();
  const route = report.chain?.deep?.creatorFeeRoute;
  const history = route?.history;
  const read: FeeFlowRpc = async (method, params) => {
    opts.signal?.throwIfAborted();
    const value = await (opts.rpc ?? rpcResult)(method, params, opts.signal);
    opts.signal?.throwIfAborted();
    return value;
  };
  const list = async (address: string, limit: number): Promise<Signature[]> => {
    const rows = await read("getSignaturesForAddress", [address, { limit, commitment: "finalized" }]);
    if (!Array.isArray(rows) || rows.length > limit || !rows.every(validSignature) ||
      new Set(rows.map(row => row.signature)).size !== rows.length || rows.some((row, i) => i && row.slot > rows[i - 1].slot)) {
      throw new Error("Incomplete finalized signature index");
    }
    return rows;
  };
  let missingReceipts = 0;
  const receipt = async (row: Signature) => {
    const raw = await read("getTransaction", [row.signature, { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }]);
    const tx = raw as FeeReceipt | null;
    if (tx?.meta?.err !== null || tx.slot !== row.slot || tx.transaction?.signatures?.[0] !== row.signature) {
      missingReceipts++;
      return;
    }
    return tx;
  };
  const downstream = async <T>(address: string, anchor: Signature, startTime: number | null | undefined, decode: (tx: FeeReceipt) => T | undefined) => {
    const rows = await list(address, historyLimit);
    const anchorIndex = rows.findIndex(row => row.signature === anchor.signature && row.slot === anchor.slot);
    // Without the anchor, subsequent signatures may still show an operation, but cannot prove adjacent balances.
    const candidates = rows.slice(0, anchorIndex === -1 ? rows.length : anchorIndex).reverse()
      .filter(row => row.err === null && row.slot > anchor.slot).slice(0, receiptsPerLeg);
    const decoded = await Promise.all(candidates.map(async row => {
      const tx = await receipt(row);
      if (!tx || typeof startTime !== "number" || typeof tx.blockTime !== "number" ||
        tx.blockTime < startTime || tx.blockTime - startTime > maxAge) return;
      const finding = decode(tx);
      if (!finding) return;
      const oldestSlotComplete = rows.length < historyLimit || anchor.slot > rows[rows.length - 1].slot;
      const adjacent = anchorIndex > 0 && oldestSlotComplete && rows[anchorIndex - 1].signature === row.signature &&
        rows.filter(r => r.slot === row.slot || r.slot === anchor.slot).length === 2;
      return { row, tx, finding, adjacent };
    }));
    return decoded.find(result => result !== undefined);
  };

  try {
    const cached = history?.scope === "token" && history.searchedAddress === config ? history.payouts : [];
    const pointers = cached.filter(p => typeof p.signature === "string" && mainnetSignature(p.signature) === p.signature)
      .sort((a, b) => b.slot - a.slot);
    const pointer = pointers.find(p => p.asset === "SOL") ?? pointers[0];
    const seeds = pointer ? [{ slot: pointer.slot, signature: pointer.signature, confirmationStatus: "finalized", err: null }] :
      (await list(config, receiptsPerLeg)).filter(row => row.err === null);
    const results = await Promise.all(seeds.map(async row => {
      const tx = await receipt(row);
      if (!tx) return;
      const payouts = verifyFeePayouts(tx, row, mint, { scope: "token", searchedAddress: config });
      const payout = payouts.find(p => p.asset === "SOL" && p.recipients.length > 0) ?? payouts.find(p => p.recipients.length > 0);
      if (payout) return { row, tx, payout };
    }));
    const first = results.find(result => result?.payout.asset === "SOL") ?? results.find(result => result !== undefined);
    if (!first) {
      const status = missingReceipts ? "unavailable" : "unverified";
      step("Creator fee payout", status, "No finalized distribution tied to this mint was decoded from " + seeds.length +
        " candidate signatures. A creator-wide collection can include fees from several mints.", "https://solscan.io/account/" + config);
      return finish(status, "The sample does not establish a mint-specific payout to trace.");
    }
    const { row: feeRow, tx: feeTx, payout } = first;
    // The largest paid recipient gives one deterministic branch when the fee event distributes to several owners.
    const recipient = payout.recipients.reduce((best, r) => BigInt(r.amountRaw) > BigInt(best.amountRaw) ? r : best);
    const wallet = recipient.address, paid = BigInt(recipient.amountRaw);
    const total = payout.recipients.reduce((sum, r) => sum + BigInt(r.amountRaw), 0n);
    const decimals = payout.asset === "USDC" ? 6 : 9;
    const destination = wallet === recipient.destination ? wallet : recipient.destination + " (owner " + wallet + ")";
    step("Creator fee payout", "verified", units(paid, decimals) + " " + payout.asset + " reached " + destination +
      " at " + timestamp(feeTx) + ". This distribution paid " + units(total, decimals) + " " + payout.asset +
      " across " + payout.recipients.length + " recipient(s).", link(feeRow.signature));
    if (payout.asset !== "SOL") {
      step("Buyback and burn", "unsupported", "Following this " + payout.asset + " payout through a swap requires a supported quote-token route. This check follows native SOL into direct Pump curve buys.");
      return finish("partial", "A creator fee payout is verified. Its use for a buyback and burn remains open.");
    }
    const buy = await downstream(wallet, feeRow, feeTx.blockTime, tx => readCurveBuy(tx, wallet, mintString, curve));
    if (!buy) {
      step("Buyback", missingReceipts ? "unavailable" : "unverified", "No direct native SOL Pump curve buy of this mint was verified in the available sample of the recipient's activity. Routed swaps and other venues require separate evidence.");
      step("Burn of purchased tokens", "unverified", "A linked buy and a finalized SPL burn from its receiving token account are still required.");
      return finish("partial", "The creator fee payout is verified. Its use for a buyback and burn remains open.");
    }
    const buyTx = buy.finding;
    step("Token purchase", "verified", wallet + " paid " + units(buyTx.lamports, 9) + " SOL to the curve and received " +
      units(buyTx.quantity, buyTx.bought.decimals) + " tokens in " + buyTx.account + " at " + timestamp(buy.tx) + ".", link(buy.row.signature));
    const balances = nativeBalances(feeTx, wallet);
    const funded = !!balances && buy.adjacent && buyTx.isolatedSpend && balances.pre === 0n &&
      balances.post === paid - balances.fee && buyTx.native.pre === balances.post;
    const samplePercent = units((buyTx.lamports * 10000n + total / 2n) / total, 2);
    step("Source of purchase funds", funded ? "verified" : "unverified", funded ?
      "The recipient started with zero SOL. Its next indexed transaction paid about " + samplePercent +
      "% of this one distribution to the curve. Other distributions and later spending remain outside this measurement." :
      "The wallet already held other SOL, had intervening activity, or lacks an uninterrupted balance record. The amount funded by this payout is unknown.");
    const burn = await downstream(buyTx.account, buy.row, feeTx.blockTime, tx => readBurn(tx, wallet, mintString, buyTx.account, buyTx.program));
    if (!burn) {
      step("Burn of purchased tokens", missingReceipts ? "unavailable" : "unverified", "No finalized direct SPL burn from the purchase account was verified in this sample.");
      return finish("partial", "A fee payout and token purchase are visible. A linked burn is still unverified.");
    }
    const retired = burn.finding;
    step("Token burn", "verified", wallet + " burned " + units(retired.amount, retired.decimals) + " tokens of mint " +
      mintString + " from " + buyTx.account + " at " + timestamp(burn.tx) + ".", link(burn.row.signature));
    const isolated = buyTx.bought.pre === 0n && burn.adjacent && retired.pre === buyTx.bought.post &&
      retired.decimals === buyTx.bought.decimals && retired.amount <= buyTx.quantity;
    step("Payout through burn", funded && isolated ? "verified" : "unverified", funded && isolated ?
      "Verified in this sample: " + units(buyTx.lamports, 9) + " SOL paid to the curve; " + units(buyTx.quantity, retired.decimals) +
      " tokens bought and " + units(retired.amount, retired.decimals) + " of them burned. The purchase account started empty and its next transaction was this burn." :
      "A pre-existing balance, intervening activity or incomplete history prevents attributing this burn amount to the sampled creator fees.");
    return finish("partial", funded && isolated ?
      "One fee-funded purchase and burn is verified. The project's overall fee allocation remains unverified." :
      "The payout, purchase and burn are visible. Their complete funding link remains unverified.");
  } catch {
    step("Data availability", "unavailable", "Finalized RPC data was interrupted or incomplete. The remaining links need another check.");
    return finish(steps.some(s => s.status === "verified") ? "partial" : "unavailable", "The available finalized data is incomplete for this claim.");
  }
}
