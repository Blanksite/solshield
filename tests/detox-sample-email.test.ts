import { expect, it } from "vitest";
import { digestMail, sampleDigestMail } from "../src/lib/detox-monitor/mail";

it("previews the same 30-day findings, clearly marked as sample data without a subscription link", () => {
  const sample = sampleDigestMail("demo@example.test", "2026-12-08", "http://127.0.0.1:4877");
  expect(sample.subject).toMatch(/^\[Test\]/);
  for (const body of [sample.text, sample.html]) {
    expect(body).toContain("3 permissions still active");
    expect(body).toContain("2 monitored wallets");
    expect(body).toContain("Sample wallet A");
    expect(body).toContain("not been subscribed");
    expect(body).not.toContain("unsubscribe=");
  }
  expect(sample.key).toBe(sampleDigestMail("Demo@example.test", "2026-12-08", "http://localhost:4877").key);
  expect(sample.html).toMatch(/src="cid:solshield-wallet-detox-logo"[\s\S]*<h1/);
  expect(() => sampleDigestMail("demo@example.test", "2026-12-08", "https://example.com")).toThrow();
});

it("keeps user-supplied labels out of live mail and escapes HTML in wallet evidence", () => {
  const email = digestMail({
    email: "demo@example.test", priorAttempt: false, unsubscribeToken: "abc123", batch: {
      id: "batch-1", checkedAt: 0,
      lines: [{ label: "https://untrusted.example", network: "Base", walletId: "demo",
        address: "<img/>f0000000000000012345", activeCount: 1, active: [] }],
    },
  });
  expect(email.html).toContain("&lt;img/&gt;");
  expect(email.html).not.toContain("untrusted.example");
  expect(email.text).toContain("?unsubscribe=abc123");
  expect(email.html).not.toContain("Local test");
});
