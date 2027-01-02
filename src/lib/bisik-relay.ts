import { createHmac, timingSafeEqual } from "node:crypto";

const endpoint = "https://api.venice.ai/api/v1";
const protocol = "near-v4";
const pubkey = /^(?:0x)?[a-f\d]{64}$/i;
const invalid = { status: 400, body: { error: "Invalid request." } };
const unavailable = { status: 503, body: { error: "Encrypted analysis unavailable." } };
const exact = (obj: Record<string, unknown>, fields: string[]) =>
  Object.keys(obj).length === fields.length && fields.every((field) => Object.hasOwn(obj, field));
const keyId = (key: string) => key.toLowerCase().replace(/^0x/, "");

// The server cannot see the prompt or enforce a token budget inside the envelope.
// Use a dedicated provider key with a spending cap and a separate daily request quota.
export async function bisikRelay(
  body: Record<string, unknown>,
  ip: string,
  take: (ip: string) => Promise<string>,
) {
  const apiKey = process.env.BISIK_VENICE_API_KEY?.trim();
  const model = process.env.BISIK_VENICE_MODEL?.trim();
  if (!apiKey || !model || !/^[\w./:-]{1,128}$/.test(model)) return unavailable;
  const auth = { Authorization: "Bearer " + apiKey };
  const common = { cache: "no-store", redirect: "error" } as const;
  const query = new URLSearchParams({ model, signing_algo: "ed25519" });
  function bind(upstream: string, publicKey: string, expiry: number) {
    return createHmac("sha256", apiKey!)
      .update(JSON.stringify(["bisik-v1", model, upstream, keyId(publicKey), ip, expiry]))
      .digest();
  }

  if (body.action === "session") {
    if (!exact(body, ["action", "nonce"]) || typeof body.nonce !== "string" || !/^[a-f\d]{64}$/.test(body.nonce))
      return invalid;
    const models = await fetch(endpoint + "/models", {
      ...common,
      headers: auth,
      signal: AbortSignal.timeout(8000),
    });
    if (!models.ok) return unavailable;
    const listing = await models.json();
    type Model = { id: string; model_spec?: { capabilities?: { e2eeProtocols?: string[] } } };
    if (
      !listing.data?.some(
        (item: Model) => item.id === model && item.model_spec?.capabilities?.e2eeProtocols?.includes(protocol),
      )
    )
      return unavailable;

    query.set("nonce", body.nonce);
    const attest = await fetch(endpoint + "/tee/attestation/near/4?" + query, {
      ...common,
      headers: auth,
      signal: AbortSignal.timeout(14000),
    });
    if (!attest.ok) return unavailable;
    const report = await attest.json();
    const worker = report.model_attestations?.[0];
    if (
      report.verified !== true ||
      report.protocol !== protocol ||
      report.nonce !== body.nonce ||
      typeof report.upstream_model !== "string" ||
      !report.upstream_model ||
      worker?.signing_algo !== "ed25519" ||
      !pubkey.test(worker.signing_public_key)
    )
      return unavailable;
    const expiry = Date.now() + 120000;
    const mac = bind(report.upstream_model, worker.signing_public_key, expiry).toString("hex");
    return { body: { report, ticket: expiry + "." + mac } };
  }

  if (body.action === "receipt") {
    if (!exact(body, ["action", "id"]) || typeof body.id !== "string" || !/^[\w.:-]{1,180}$/.test(body.id))
      return invalid;
    query.set("request_id", body.id);
    const receipt = await fetch(endpoint + "/tee/signature?" + query, {
      ...common,
      headers: { ...auth, "X-Venice-TEE-E2EE-Version": protocol },
      signal: AbortSignal.timeout(12000),
    });
    if (!receipt.ok) return unavailable;
    return { body: await receipt.json() };
  }

  const { ticket, clientKey, modelKey, wire } = body;
  if (
    body.action !== "complete" ||
    !exact(body, ["action", "ticket", "clientKey", "modelKey", "wire"]) ||
    typeof clientKey !== "string" ||
    !pubkey.test(clientKey) ||
    typeof modelKey !== "string" ||
    !pubkey.test(modelKey) ||
    typeof ticket !== "string" ||
    !/^\d{13}\.[a-f\d]{64}$/.test(ticket) ||
    typeof wire !== "string" ||
    wire.length > 45000
  )
    return invalid;
  const [expires, tag] = ticket.split(".");
  if (Number(expires) < Date.now()) return invalid;
  let envelope;
  try {
    envelope = JSON.parse(wire);
  } catch {
    return invalid;
  }
  // Reject duplicate keys, extra fields and plaintext before contacting the provider.
  if (
    !envelope ||
    !exact(envelope, ["model", "stream", "encrypted_request"]) ||
    JSON.stringify(envelope) !== wire ||
    typeof envelope.model !== "string" ||
    envelope.stream !== false ||
    typeof envelope.encrypted_request !== "string" ||
    !/^[0-9a-f]{656,}$/i.test(envelope.encrypted_request) ||
    envelope.encrypted_request.length % 2 ||
    !timingSafeEqual(Buffer.from(tag, "hex"), bind(envelope.model, modelKey, Number(expires)))
  )
    return invalid;
  if ((await take(ip)) !== "ok") return { status: 429, body: { error: "Bisik quota reached." } };
  const res = await fetch(endpoint + "/chat/completions", {
    ...common,
    method: "POST",
    signal: AbortSignal.timeout(45000),
    body: wire,
    headers: {
      ...auth,
      "Content-Type": "application/json",
      "X-Venice-Model-Id": model,
      "X-Venice-TEE-E2EE-Version": protocol,
      "X-Venice-TEE-Signing-Algo": "ed25519",
      "X-Venice-TEE-Client-Pub-Key": clientKey,
      "X-Venice-TEE-Model-Pub-Key": modelKey,
    },
  });
  if (res.status === 421) return { status: 421, body: { error: "Re-attest." } };
  if (
    !res.ok ||
    res.headers.get("x-venice-tee") !== "true" ||
    keyId(res.headers.get("x-venice-tee-model-pub-key") ?? "") !== keyId(modelKey)
  )
    return unavailable;
  return { body: { payload: Buffer.from(await res.arrayBuffer()).toString("base64") } };
}
