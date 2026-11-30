import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { collectPumpCreatorFees } from "../src/lib/buildcheck/pump-creator-fees";
import { PUMP_PROGRAM_ID, pumpCurveForMint } from "../src/lib/holder-vaults";

const fees = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
const mint = Keypair.fromSeed(Buffer.alloc(32, 1)).publicKey;
const creator = Keypair.fromSeed(Buffer.alloc(32, 2)).publicKey;
const recipient = Keypair.fromSeed(Buffer.alloc(32, 3)).publicKey;
const [sharing, bump] = PublicKey.findProgramAddressSync([Buffer.from("sharing-config"), mint.toBuffer()], fees);
const account = (owner: PublicKey, bytes: Buffer) => ({
  owner: owner.toBase58(), executable: false, data: [bytes.toString("base64"), "base64"] as [string, string],
});
const curve = (configuredCreator: PublicKey) => {
  const data = Buffer.alloc(81);
  Buffer.from("17b7f83760d8ac60", "hex").copy(data);
  configuredCreator.toBuffer().copy(data, 49);
  return data;
};
const config = () => {
  const bytes = Buffer.alloc(148);
  Buffer.from("d84a0900388c5d4b", "hex").copy(bytes);
  bytes[8] = bump;
  bytes[9] = 2;
  bytes[10] = 1;
  mint.toBuffer().copy(bytes, 11);
  creator.toBuffer().copy(bytes, 43);
  bytes.writeUInt32LE(2, 76);
  creator.toBuffer().copy(bytes, 80);
  bytes.writeUInt16LE(7500, 112);
  recipient.toBuffer().copy(bytes, 114);
  bytes.writeUInt16LE(2500, 146);
  return bytes;
};
const snapshot = (curveData: Buffer, sharingData?: Buffer, owner = fees) => ({
  context: { slot: 24000000 },
  value: [account(PUMP_PROGRAM_ID, curveData), sharingData ? account(owner, sharingData) : null],
});

describe("Pump creator fee configuration", () => {
  it("reads the configured single recipient with no payout claim", async () => {
    const read = vi.fn(async () => snapshot(curve(creator), config()));
    expect(await collectPumpCreatorFees(mint, read)).toEqual({
      status: "single", slot: 24000000, graduated: false, curve: pumpCurveForMint(mint).toBase58(),
      recipients: [{ address: creator.toBase58(), shareBps: 10000 }],
    });
    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith([pumpCurveForMint(mint).toBase58(), sharing.toBase58()]);
  });

  it("matches the shared config to the mint and shows both recipients", async () => {
    const graduated = curve(sharing);
    graduated[48] = 1;
    expect(await collectPumpCreatorFees(mint, async () => snapshot(graduated, config()))).toMatchObject({
      status: "shared", sharingConfig: sharing.toBase58(), graduated: true,
      recipients: [{ address: creator.toBase58(), shareBps: 7500 }, { address: recipient.toBase58(), shareBps: 2500 }],
    });
  });

  it.each(["wrong mint", "wrong owner", "wrong shares", "duplicate recipient", "unknown version", "truncated"])(
    "withholds recipients for %s", async reason => {
      let data = config();
      if (reason === "wrong mint") recipient.toBuffer().copy(data, 11);
      if (reason === "wrong shares") data.writeUInt16LE(2499, 146);
      if (reason === "duplicate recipient") creator.toBuffer().copy(data, 114);
      if (reason === "unknown version") data[9] = 255;
      if (reason === "truncated") data = data.subarray(0, 147);
      const result = await collectPumpCreatorFees(mint, async () => snapshot(curve(sharing), data, reason === "wrong owner" ? creator : fees));
      expect(result).toMatchObject({ status: "unverified", recipients: [] });
    },
  );

  it("does not present a paused configuration as an active route", async () => {
    const data = config();
    data[10] = 0;
    expect(await collectPumpCreatorFees(mint, async () => snapshot(curve(sharing), data)))
      .toMatchObject({ status: "paused", recipients: [] });
  });

  it("returns no section when the Pump curve cannot be verified", async () => {
    const badOwner = { context: { slot: 24000000 }, value: [account(creator, curve(creator)), null] };
    for (const response of [badOwner, null]) {
      expect(await collectPumpCreatorFees(mint, async () => response)).toBeUndefined();
    }
  });
});
