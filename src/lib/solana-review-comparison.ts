import type { ReviewedSolTransfer } from "./solana-transfer-review";

export interface FinalizedSolTransferReview {
  status: "success" | "failed" | "metadata-unavailable";
  messageHash: string;
  transfer: ReviewedSolTransfer | null;
  fee: string | null;
}

export function readSolTransferReviewCode(code: string) {
  const match = /^SS1\.([a-f0-9]{64})\.([1-9A-HJ-NP-Za-km-z]{32,44})\.([1-9A-HJ-NP-Za-km-z]{32,44})\.([1-9]\d{0,19})$/.exec(code.trim());
  if (!match || BigInt(match[4]) > 0xffffffffffffffffn) return null;
  const [, messageHash, source, recipient, lamports] = match;
  return { messageHash, source, recipient, lamports };
}

export function compareSolTransferReview(
  review: NonNullable<ReturnType<typeof readSolTransferReviewCode>>,
  record: FinalizedSolTransferReview
) {
  if (record.messageHash !== review.messageHash) return "different-message";
  if (record.status === "failed") return "failed";
  if (record.status !== "success" || !record.transfer) return "unavailable";
  const { source, recipient, lamports } = record.transfer;
  return source === review.source && recipient === review.recipient && lamports === review.lamports
    ? "matched" : "different-transfer";
}
