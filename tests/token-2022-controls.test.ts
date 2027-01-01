import { ExtensionType, PermanentDelegateLayout, TOKEN_2022_PROGRAM_ID, TransferHookLayout, type Mint } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { readToken2022Controls } from "../src/lib/token-2022-controls";
import { analyzeMintState } from "../src/lib/token-scanner";

const key = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte));

function extension(kind: ExtensionType, data: Buffer) {
  const header = Buffer.alloc(4);
  header.writeUInt16LE(kind, 0);
  header.writeUInt16LE(data.length, 2);
  return Buffer.concat([header, data]);
}

function mintWithControls(delegate: PublicKey, programId: PublicKey, authority = key(5)): Mint {
  const permanentDelegate = Buffer.alloc(PermanentDelegateLayout.span);
  PermanentDelegateLayout.encode({ delegate }, permanentDelegate);
  const transferHook = Buffer.alloc(TransferHookLayout.span);
  TransferHookLayout.encode({ authority, programId }, transferHook);
  return {
    address: key(9), mintAuthority: null, supply: 1000n, decimals: 6, isInitialized: true, freezeAuthority: null,
    tlvData: Buffer.concat([
      extension(ExtensionType.PermanentDelegate, permanentDelegate),
      extension(ExtensionType.TransferHook, transferHook),
    ]),
  };
}

describe("Shared Token-2022 control evidence", () => {
  it("keeps BuildCheck's scanner addresses identical to the reader used by Wallet Detox", () => {
    const delegate = key(10);
    const program = key(11);
    const mint = mintWithControls(delegate, program);
    const evidence = { permanentDelegate: delegate.toBase58(), transferHookProgramId: program.toBase58(), transferHookAuthority: key(5).toBase58() };
    expect(readToken2022Controls(mint)).toEqual(evidence);
    expect(analyzeMintState({ mint, programOwner: TOKEN_2022_PROGRAM_ID.toBase58() })).toMatchObject(evidence);
  });

  it("treats zero-value addresses as inactive in both tools", () => {
    const mint = mintWithControls(PublicKey.default, PublicKey.default, PublicKey.default);
    const evidence = { permanentDelegate: null, transferHookProgramId: null, transferHookAuthority: null };
    expect(readToken2022Controls(mint)).toEqual(evidence);
    expect(analyzeMintState({ mint, programOwner: TOKEN_2022_PROGRAM_ID.toBase58() })).toMatchObject(evidence);
  });

  it("says so when a program can still be added later", () => {
    const mint = mintWithControls(PublicKey.default, PublicKey.default);
    expect(readToken2022Controls(mint)).toEqual({ permanentDelegate: null, transferHookProgramId: null, transferHookAuthority: key(5).toBase58() });
    const report = analyzeMintState({ mint, programOwner: TOKEN_2022_PROGRAM_ID.toBase58() });
    const flags = report.flags.filter(flag => flag.code.startsWith("TOKEN_2022_TRANSFER_HOOK"));
    expect(flags).toMatchObject([{ code: "TOKEN_2022_TRANSFER_HOOK_LATER", severity: "MEDIUM" }]);
    const closed = analyzeMintState({ mint: mintWithControls(PublicKey.default, PublicKey.default, PublicKey.default), programOwner: TOKEN_2022_PROGRAM_ID.toBase58() });
    expect(report.riskScore).toBeGreaterThan(closed.riskScore);
  });
});
