import { decodeAbiUint256, EVM_CHAINS, evmRpcCall } from "./evm-security";
import { solanaRpc } from "./money-trail-sources";

/** A coin has a project behind it, so BuildCheck reads it. Everything else goes to the Wallet Terminal. */
export type AddressKind = "coin" | "wallet";

const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);

/** A mint is 82 bytes. With extensions it is longer, and byte 165 says what the account is: 1 is a mint, 2 holds someone's coins. */
export function isMint(account: unknown): boolean {
  const { owner, data } = (account ?? {}) as { owner?: unknown; data?: unknown };
  if (typeof owner !== "string" || !TOKEN_PROGRAMS.has(owner) || !Array.isArray(data) || typeof data[0] !== "string") return false;
  const bytes = Buffer.from(data[0], "base64");
  return bytes.length === 82 || (bytes.length > 165 && bytes[165] === 1);
}

export async function addressKind(family: "solana" | "evm", address: string): Promise<AddressKind> {
  if (family === "solana") {
    const result = await solanaRpc("getAccountInfo", [address, { encoding: "base64", commitment: "finalized" }]) as { value?: unknown } | null;
    return isMint(result?.value) ? "coin" : "wallet";
  }
  // Every coin says how many decimals it has. A wallet doesn't answer. The first network that does is enough.
  return Promise.any(Object.values(EVM_CHAINS).map(async (chain): Promise<AddressKind> => {
    const decimals = decodeAbiUint256(await evmRpcCall<string>(chain.rpcUrls, "eth_call", [{ to: address, data: "0x313ce567" }, "latest"], { timeoutMs: 3000 }));
    if (decimals === null || decimals > 36n) throw new Error("Not a coin here");
    return "coin";
  })).catch((): AddressKind => "wallet");
}
