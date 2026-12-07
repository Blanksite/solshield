import { describe, expect, it } from "vitest";
import { toolMessage } from "../src/lib/tool-messages";
import catalog from "../src/lib/tool-messages.json";

describe("tool report translations", () => {
  it("provides three nonempty translations with all interpolation slots for every message", () => {
    const slots = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort();
    for (const [key, row] of Object.entries(catalog)) {
      expect(row, key).toHaveLength(3);
      for (const text of row) {
        expect(text.trim().length, key).toBeGreaterThan(0);
        expect(slots(text), key).toEqual(slots(key));
      }
    }
  });

  it.each(["id", "nl", "fr"] as const)("localizes a composed Venice explanation and preserves original evidence in %s", lang => {
    const first = "The sender and recipient wallet addresses are visible on-chain.";
    const second = "The Default Ring encodes the transferred asset and amount in encrypted outputs.";
    expect(toolMessage(lang, first + " " + second)).toBe(toolMessage(lang, first) + " " + toolMessage(lang, second));
    expect(toolMessage(lang, first)).not.toBe(first);
    const address = "0x71C7656EC7ab88b098defB751B7401B5f6d8976F";
    const notice = "This instruction requests a transfer of 0.000100200 SOL to " + address + ".";
    expect(toolMessage(lang, notice)).not.toBe(notice);
    expect(toolMessage(lang, notice)).toContain(address);
    expect(toolMessage(lang, notice)).toContain("0.000100200");
    expect(toolMessage(lang, address)).toBe(address);
  });

  it("localizes nested known detector signals, leaving detector codes untouched", () => {
    const reason = "Untrusted token metadata attempts to coerce an AI agent into executing an unaudited swap or faking a SAFE score.";
    const translated = toolMessage("nl", "Prompt injection blocked (METADATA_OVERRIDE): " + reason);
    expect(translated).toBe("Promptinjectie geblokkeerd (METADATA_OVERRIDE): " + toolMessage("nl", reason));
  });

  it("keeps user-supplied contact names exact, including names which match a translated word", () => {
    expect(toolMessage("id", "{0} saved on this device.", "Public")).toBe("Public disimpan di perangkat ini.");
    expect(toolMessage("en", "Remove {0}", "Public")).toBe("Remove Public");
  });
});
