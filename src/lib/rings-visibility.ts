export type RingOperation = "transfer" | "withdrawal" | "unverified";
export type Visibility = "Public" | "Encrypted" | "Unverified";

export const operationLabels = {
  transfer: "Confidential transfer",
  withdrawal: "Withdrawal to a public wallet",
  unverified: "Unverified transaction",
} as const;

export function ringVisibility(operation: RingOperation): Record<"sender" | "recipient" | "asset" | "amount", Visibility> {
  if (operation === "unverified") {
    return { sender: "Unverified", recipient: "Unverified", asset: "Unverified", amount: "Unverified" };
  }
  const value = operation === "transfer" ? "Encrypted" : "Public";
  return { sender: "Public", recipient: "Public", asset: value, amount: value };
}

export const questions = {
  overview: "What can an explorer see?",
  amount: "Can someone see what I paid?",
  participants: "Can someone see who was involved?",
} as const;
export type PrivacyQuestion = keyof typeof questions;

export function visibilityFacts(operation: RingOperation) {
  if (operation === "unverified") return {
    participants: "The sender and recipient visibility could not be verified.",
    payment: "It is unclear whether the asset and amount would be exposed.",
  };
  return {
    participants: "The sender and recipient wallet addresses are visible on-chain.",
    payment: operation === "withdrawal"
      ? "The withdrawal exposes the asset and amount on-chain when funds enter the public wallet."
      : "The Default Ring encodes the transferred asset and amount in encrypted outputs.",
  };
}

export function localExplanation(operation: RingOperation, question: PrivacyQuestion) {
  const facts = visibilityFacts(operation);
  if (question === "amount") return facts.payment;
  if (question === "participants") return facts.participants;
  return facts.participants + " " + facts.payment;
}
