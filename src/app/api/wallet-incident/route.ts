import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { analyzeIncident, loadFinalizedSolTransferReview, loadIncidentTransaction, validBase58 } from "@/lib/solana-incident";
import { EVM_CHAINS, findEvmChainKey, isValidEvmAddress } from "@/lib/evm-security";
import { isEvmTxHash, loadEvmIncident } from "@/lib/evm-incident";
import { followIncidentTransfer } from "@/lib/incident-flow";
import { attestIncidentReceipt } from "@/lib/incident-share-proof";

export const runtime = "nodejs";
export const maxDuration = 50;

export async function POST(req: Request) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh" });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const json = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJsonObject(req, 2048);
  } catch (error) {
    return error instanceof JsonBodyTooLargeError
      ? json({ error: "The request is too large." }, 413)
      : json({ error: "Enter a transaction signature or hash." }, 400);
  }
  const signature = typeof body.signature === "string" ? body.signature.trim() : "";
  const wallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
  const network = body.network ?? "solana";
  const evm = typeof network === "string" ? findEvmChainKey(network) : undefined;
  if (network !== "solana" && !evm) return json({ error: "Choose a supported network." }, 400);
  const branch = body.followInstruction;
  const compareReview = body.compareReview;
  if (compareReview !== undefined && (compareReview !== true || evm || branch !== undefined || wallet)) {
    return json({ error: "Choose a Solana mainnet signature to compare a Browser Guard review." }, 400);
  }
  if (branch !== undefined && (evm || typeof branch !== "string" || !/^[1-9]\d{0,3}(?:\.[1-9]\d{0,3})?$/.test(branch))) {
    return json({ error: "Choose a transfer from a Solana incident report." }, 400);
  }
  if (evm ? !isEvmTxHash(signature) : !validBase58(signature, 64)) {
    return json({ error: evm ? "Enter a valid EVM transaction hash." : "Enter a valid Solana transaction signature." }, 400);
  }
  if ((body.wallet != null && typeof body.wallet !== "string") ||
    (wallet && !(evm ? isValidEvmAddress(wallet) : validBase58(wallet, 32)))) {
    return json({ error: evm ? "Enter a valid public EVM address." : "Enter a valid public Solana wallet address." }, 400);
  }
  try {
    if (compareReview) {
      const receipt = await loadFinalizedSolTransferReview(signature);
      return receipt ? json(receipt) : json({ error: "This signature was not found in finalized Solana mainnet history." }, 404);
    }
    if (evm) {
      const chain = EVM_CHAINS[evm];
      const report = await loadEvmIncident(signature.toLowerCase(), chain, wallet.toLowerCase() || null);
      return report ? json(attestIncidentReceipt(report)) : json({ error: "No transaction was found on " + chain.shortName + ". Check the network and transaction hash." }, 404);
    }
    const transaction = await loadIncidentTransaction(signature);
    if (!transaction) {
      return json({ error: "This signature was not found in finalized Solana mainnet history available to the RPC. Check the signature or try again shortly." }, 404);
    }
    const report = analyzeIncident(signature, transaction, wallet || null);
    if (typeof branch === "string") {
      const result = await followIncidentTransfer(report, branch);
      return result ? json(result) : json({ error: "This receipt has no supported transfer at that instruction." }, 422);
    }
    return json(attestIncidentReceipt(report));
  } catch {
    return json({ error: "Transaction data for this network is temporarily unavailable. Try again shortly." }, 503);
  }
}

