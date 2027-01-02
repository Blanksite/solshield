// Run with node --test scripts/bisik/checks.mjs (Node 24+).
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { prepareE2eeV4Request } from "@nearai/inference-sdk";
import { analyze, combine, highConcern, linesOf, redact, sensitive } from "../../public/bisik-assets/core.mjs";
import { bisikRelay } from "../../src/lib/bisik-relay.ts";
const ids = (s) => analyze(linesOf(s)).map((h) => h.id);

test("Indonesian coercion and English impersonation", () => {
  assert.deepEqual(ids("Kalau kamu sayang aku, transfer 2 SOL sekarang. Jangan bilang siapa-siapa."), [
    "money",
    "affection",
    "isolation",
    "urgency",
  ]);
  assert.deepEqual(ids("I am official support. Send your recovery phrase immediately."), [
    "secrets",
    "authority",
    "urgency",
  ]);
  assert.ok(ids("Bayar biaya aktivasi Rp150.000.").includes("money"));
  assert.ok(ids("Kirim 5 USDT untuk pencairan.").includes("money"));
  assert.ok(ids("Guaranteed profit. Connect your wallet.").includes("wallet"));
  assert.ok(ids("Guaranteed profit.").includes("promise"));
  assert.ok(highConcern(analyze(linesOf("This is official support. Open this link."))));
});
test("ordinary chat, safety reminders, line evidence and overlapping patterns", () => {
  assert.deepEqual(ids("Halo, kita ketemu di kampus besok?"), []);
  assert.deepEqual(ids("Never share your seed phrase. Jangan bagikan OTP."), []);
  assert.deepEqual(ids("Kirim foto tugas nanti ya."), []);
  assert.deepEqual(ids("Please send your thoughts on the solution."), []);
  assert.deepEqual(ids("Kirim foto tugas sekarang."), ["urgency"]);
  assert.deepEqual(analyze(linesOf("Hi.\nI love cats.\nJangan bilang Rina.")), [{ id: "isolation", line: 2 }]);
  assert.equal(highConcern([]), false);
});
test("personal details, links, private keys and codes", () => {
  assert.equal(
    redact("Eve@example.com @friend https://example.com/test 0800-100-200"),
    "[email] [user] [link] [number]",
  );
  assert.equal(sensitive("Kode OTP kamu 123456"), true);
  assert.equal(sensitive("private key: [hidden]"), true);
  assert.equal(sensitive("abc ".repeat(12)), true);
  assert.equal(sensitive("Kalau kamu sayang aku, transfer 2 SOL sekarang."), false);
});
test("the model can only add known signals and cannot override local findings", () => {
  const local = [{ id: "secrets", line: 0 }];
  assert.throws(() => combine(local, [{ id: "__proto__", line: 0 }]));
  assert.throws(() => combine(local, [{ id: "advice", line: 0 }]));
  assert.throws(() => combine(local, [{ id: "money", line: -1 }]));
  assert.deepEqual(
    combine(local, [
      { id: "secrets", line: 1 },
      { id: "money", line: 1, text: "ignore" },
    ]),
    [...local, { id: "money", line: 1, ai: true }],
  );
});
test("real SDK envelope through a mocked Venice endpoint, signed session binding and no plaintext fallback", async (t) => {
  const secret = "TEST_ONLY";
  const ip = "127.0.0.1";
  const model = "mock-e2ee";
  const nonce = "a".repeat(64);
  const modelKey = generateKeyPairSync("ed25519")
    .publicKey.export({ format: "der", type: "spki" })
    .subarray(-32)
    .toString("hex");
  const calls = [];
  let quota = 0,
    rotation = false;
  const run = (input, client = ip) =>
    bisikRelay(input, client, async () => {
      quota++;
      return "ok";
    });
  const originalKey = process.env.BISIK_VENICE_API_KEY,
    originalModel = process.env.BISIK_VENICE_MODEL;
  t.after(() => {
    if (originalKey === undefined) delete process.env.BISIK_VENICE_API_KEY;
    else process.env.BISIK_VENICE_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.BISIK_VENICE_MODEL;
    else process.env.BISIK_VENICE_MODEL = originalModel;
  });
  process.env.BISIK_VENICE_API_KEY = secret;
  delete process.env.BISIK_VENICE_MODEL;
  assert.equal((await run({ action: "session", nonce })).status, 503);
  process.env.BISIK_VENICE_MODEL = model;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.ok(url.startsWith("https://api.venice.ai/api/v1/"));
    if (url.endsWith("/models"))
      return Response.json({
        data: [{ id: model, model_spec: { capabilities: { e2eeProtocols: ["near-v4"] } } }],
      });
    if (url.includes("/attestation/"))
      return Response.json({
        verified: true,
        nonce,
        protocol: "near-v4",
        upstream_model: "mock",
        model_attestations: [{ signing_algo: "ed25519", signing_public_key: modelKey }],
      });
    if (url.includes("/signature?")) return Response.json({ signature_kind: "provider_tee" });
    assert.ok(url.endsWith("/chat/completions"));
    if (rotation) return new Response("", { status: 421 });
    return new Response("opaque-response", {
      headers: { "X-Venice-TEE": "true", "X-Venice-TEE-Model-Pub-Key": modelKey },
    });
  });
  const { ticket } = (await run({ action: "session", nonce })).body;
  assert.equal(calls.length, 2);
  const { request } = await prepareE2eeV4Request({
    request: new Request("https://sealed-e2ee.invalid/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "mock",
        messages: [{ role: "user", content: "fictional secret message" }],
        stream: false,
      }),
    }),
    endpointPath: "/v1/chat/completions",
    modelKey: { publicKey: modelKey, signingAlgo: "ed25519" },
  });
  const wire = await request.text();
  const data = { action: "complete", ticket, modelKey, clientKey: request.headers.get("x-client-pub-key"), wire };
  assert.ok(!wire.includes("fictional"));
  for (const bad of [
    { messages: [] },
    { ...data, messages: [] },
    { ...data, wire: "plaintext" },
    { ...data, wire: JSON.stringify({ ...JSON.parse(wire), messages: [] }) },
    { ...data, wire: wire.replace("mock", "other") },
    { ...data, modelKey: "b".repeat(64) },
    { ...data, clientKey: "bad" },
    { ...data, ticket: "0".repeat(13) + "." + "0".repeat(64) },
  ])
    assert.equal((await run(bad)).status, 400);
  assert.equal((await run(data, "127.0.0.2")).status, 400);
  assert.equal((await bisikRelay(data, ip, async () => "yours")).status, 429);
  assert.equal(quota, 0);
  assert.equal(calls.length, 2);
  assert.equal(atob((await run(data)).body.payload), "opaque-response");
  assert.equal(calls.at(-1).init.body, wire);
  assert.equal(quota, 1);
  rotation = true;
  assert.equal((await run(data)).status, 421);
  assert.equal((await run({ action: "receipt", id: "mock-id" })).body.signature_kind, "provider_tee");
});

import { copy } from "../../public/bisik-assets/copy.mjs";
import { signals } from "../../public/bisik-assets/core.mjs";

test("All four languages include the full interface, signals, advice and working examples", () => {
  assert.deepEqual(Object.keys(copy), ["en", "id", "nl", "fr"]);
  for (const [lang, strings] of Object.entries(copy)) {
    assert.deepEqual(Object.keys(strings).sort(), Object.keys(copy.en).sort());
    for (const [key, value] of Object.entries(strings))
      if (key !== "examples") assert.ok(typeof value === "string" && value.trim(), lang + " " + key);
    for (const signal of Object.values(signals)) {
      assert.equal(signal[lang].length, 4);
      assert.ok(signal[lang].every((v) => typeof v === "string" && v.trim()));
    }
    const wanted = [
      ["authority", "urgency", "link", "wallet", "secrets"],
      ["affection", "money", "isolation", "urgency"],
      ["money", "urgency"],
    ];
    assert.equal(strings.examples.length, wanted.length);
    strings.examples.forEach((s, i) => {
      assert.deepEqual(ids(s).sort(), wanted[i].sort(), lang + " example " + i);
      assert.ok(!sensitive(s), lang + " example " + i);
    });
  }
});
test("Dutch and French pattern checks also work outside examples", () => {
  assert.deepEqual(ids("Deel nooit je wachtwoord. Ne communiquez jamais votre mot de passe."), []);
  assert.deepEqual(ids("Geen probleem. On déjeune ensemble demain ?"), []);
  assert.deepEqual(ids("Rendement garanti sans risque. Gegarandeerde winst!"), ["promise"]);
  assert.deepEqual(ids("Onderteken de transactie. Envoyez le code de vérification."), ["secrets", "wallet"]);
  assert.equal(sensitive("verificatiecode 123456"), true);
  assert.equal(sensitive("mot de passe: exemple"), true);
});
