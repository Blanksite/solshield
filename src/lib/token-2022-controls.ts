import { ExtensionType, getExtensionData, getPermanentDelegate, getTransferHook, type Mint } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

export function readToken2022Controls(mint: Mint) {
  const delegate = getPermanentDelegate(mint)?.delegate;
  const program = getTransferHook(mint)?.programId;
  return {
    permanentDelegate: delegate && !delegate.equals(PublicKey.default) ? delegate.toBase58() : null,
    transferHookProgramId: program && !program.equals(PublicKey.default) ? program.toBase58() : null,
  };
}

/** Token-2022 tokens can keep their name in the mint itself: two public keys, then a length and text per field. */
export function readToken2022Name(mint: Mint): { name: string | null; symbol: string | null } {
  const data = getExtensionData(ExtensionType.TokenMetadata, mint.tlvData);
  let offset = 64;
  const next = () => {
    if (!data || data.length < offset + 4) return null;
    const length = data.readUInt32LE(offset);
    if (length > 256 || data.length < offset + 4 + length) return null;
    const text = data.toString("utf8", offset + 4, offset + 4 + length).replace(/\0/g, "").trim();
    offset += 4 + length;
    return text || null;
  };
  const name = next();
  return { name, symbol: name === null ? null : next() };
}
