import { getPermanentDelegate, getTransferHook, type Mint } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

export function readToken2022Controls(mint: Mint) {
  const delegate = getPermanentDelegate(mint)?.delegate;
  const program = getTransferHook(mint)?.programId;
  return {
    permanentDelegate: delegate && !delegate.equals(PublicKey.default) ? delegate.toBase58() : null,
    transferHookProgramId: program && !program.equals(PublicKey.default) ? program.toBase58() : null,
  };
}
