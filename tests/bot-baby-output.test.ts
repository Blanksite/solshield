import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDeterministicBuildCheck } from "../src/lib/buildcheck/venice-buildcheck";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import { prepareBabyReply, renderBabyCard } from "../worker/x-baby-card";
import { fetchBotMentions, postPreparedXReportReply, prepareXReportReply, type XBotAuthConfig } from "../worker/x-client";
import { buildXReplyOutput, readPublishedXReport, renderStandardCard, resolveXRequest } from "../worker/x-mention-output";

const accounts = [
  { username: "usesolshield", id: "2120976003053023232" },
  { username: "SolShieldScan", id: "2124709065653923840" },
];
const project = { username: "project_wallet", id: "42" };
const mint = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
const archiveId = "bc_b2fb894fe2";
const site = "https://sol-shield.xyz";
const link = site + "/buildcheck?report=" + archiveId;
const archived: BuildCheckReport = {
  ...buildDeterministicBuildCheck({
    id: archiveId, createdAt: "2026-11-22T18:45:00Z", elapsedMs: 300,
    target: { rawInput: mint, kind: "token_ca", mintAddress: mint }, github: null, domain: null, chain: null, xPost: null,
    browser: { mode: "http-fallback", executableLabel: "HTTP", stops: [], notes: [], totalXhrObserved: 0,
      discoveredGithubRepos: [], discoveredWebsiteUrls: [], discoveredXUrls: [], discoveredSolanaAddresses: [] },
  }),
  inferenceMode: "deterministic-fallback", modelsUsed: [], visionSummary: null, privacyAttestation: "Fixture",
};
const config = (account: typeof accounts[number]): XBotAuthConfig => ({
  botHandle: account.username, appPublicUrl: site, bearerToken: "offline",
});

function services() {
  return {
    investigate: vi.fn().mockResolvedValue(archived),
    readPublished: vi.fn().mockResolvedValue(archived),
    renderStandard: vi.fn().mockResolvedValue(Buffer.from("standard")),
    renderBaby: vi.fn().mockResolvedValue(Buffer.from("baby")),
    traceTx: vi.fn(async () => null),
  };
}

// Preserve the display range and inherited recipients used by X. Parent URLs
// are expanded by the regular mention parser before the command is routed.
async function readRequest(account: typeof accounts[number], command: string, parent = project, parentText = "CA: " + mint, parentLink?: string, parentId = "99") {
  const hidden = "@" + parent.username + " ";
  const tag = "@" + account.username;
  const visible = command ? tag + " " + command : tag;
  const [mention] = await fetchBotMentions(config(account), account.id, "100", {
    fetchImpl: async (url, init) => {
      expect(new URL(String(url)).pathname).toBe("/2/users/" + account.id + "/mentions");
      expect(init?.method ?? "GET").toBe("GET");
      return Response.json({ data: [{
        id: "101", author_id: "12", text: hidden + visible, in_reply_to_user_id: parent.id,
        display_text_range: [hidden.length, hidden.length + visible.length],
        referenced_tweets: [{ type: "replied_to", id: parentId }],
        entities: { mentions: [
          { ...parent, start: 0, end: hidden.length - 1 },
          { ...account, start: hidden.length, end: hidden.length + tag.length },
        ] },
      }], includes: {
        users: [parent, account, { id: "12", username: "requester" }],
        tweets: [{ id: parentId, author_id: parent.id, text: parentText,
          entities: { urls: parentLink ? [{ url: "https://t.co/saved", expanded_url: parentLink }] : [] } }],
      } });
    },
  });
  return resolveXRequest(mention, config(account), account.id);
}

beforeEach(() => vi.stubGlobal("fetch", () => { throw new Error("Unexpected external request in offline integration test"); }));
afterEach(() => vi.unstubAllGlobals());

describe.each(accounts)("offline reply pipeline for @$username", account => {
  it("opens the WHOAPED example when Baby is requested under its official video", async () => {
    const id = "bc_35714bd87b";
    const origin = accounts[0];
    const post = "2126641504525373602";
    const text = "GM everyone. Ever wish a token scan could explain itself like you’re five?";
    const request = await readRequest(account, "baby", origin, text, "https://x.com/usesolshield/status/2126385939941630330", post);
    expect(request).toEqual({ kind: "report", reportId: id });
    const io = services();
    const report = { ...archived, id };
    io.readPublished.mockResolvedValue(report);
    const output = await buildXReplyOutput(request!, config(account), "card-link", io);
    expect(io.readPublished).toHaveBeenCalledExactlyOnceWith(id, site);
    expect(io.investigate).not.toHaveBeenCalled();
    expect(io.renderBaby).toHaveBeenCalledExactlyOnceWith(report, account.username);
    expect(output?.fresh).toBe(false);
    expect(output?.reply.shortText).toContain(site + "/buildcheck?report=" + id);
    expect(output?.card).toEqual(Buffer.from("baby"));
  });
  it("gives a standalone requester a way to get a Baby explanation without knowing the address", async () => {
    const command = "@" + account.username + " baby";
    const mention = { id: "101", authorId: "12", text: command, expandedUrls: [], referencedTweets: [] };
    const resolve = vi.fn();
    const request = await resolveXRequest(mention, config(account), account.id, resolve);
    expect(request).toEqual({ kind: "needs-target", reason: "missing-context" });
    expect(resolve).not.toHaveBeenCalled();
    const output = await buildXReplyOutput(request!, config(account), "card-link", services());
    expect(output?.reply.shortText).toContain("project's post or its BuildCheck card");
    expect(output?.reply.shortText).toContain(command);
    expect(output?.reply.shortText).toContain("project's X handle or token address");
    expect(output!.reply.shortText.length).toBeLessThanOrEqual(280);
  });

  it("explains when a project lookup produced no verified target", async () => {
    const command = "@" + account.username + " baby";
    const mention = { id: "101", authorId: "12", text: command, inReplyToUserId: project.id,
      visibleReply: { text: command, addressedBotId: account.id }, expandedUrls: [],
      referencedTweets: [{ type: "replied_to" as const, id: "99", authorId: project.id, text: "Project update" }] };
    const resolve = vi.fn().mockResolvedValue(null);
    const request = await resolveXRequest(mention, config(account), account.id, resolve);
    expect(resolve).toHaveBeenCalledOnce();
    expect(request).toEqual({ kind: "needs-target", reason: "unresolved" });
    const io = services();
    const output = await buildXReplyOutput(request!, config(account), "card-link", io);
    expect(output?.reply.shortText).toContain("couldn't verify which token");
    expect(output?.reply.shortText).toContain(command);
    expect(output?.card).toBeUndefined();
    expect(io.investigate).not.toHaveBeenCalled();
  });
  it("asks which labeled address to use and keeps the selected mode without running a scan", async () => {
    const second = "0xda4283f14b487034b90d865aac489994f2c680c4";
    const io = services();
    for (const command of ["", "baby"]) {
      const input = await readRequest(account, command, project, "CA: " + mint + "\nCA: " + second);
      expect(input).toMatchObject({ kind: "ambiguous", baby: command === "baby" });
      const output = await buildXReplyOutput(input!, config(account), "card-link", io);
      expect(output?.card).toBeUndefined();
      expect(output?.reply.shortText).toContain("project post · " + mint);
      expect(output?.reply.shortText).toContain("project post · " + second);
      expect(output?.reply.shortText).toContain("@" + account.username + " " + (command || "scan") + " <CA>");
      expect(output!.reply.shortText.length).toBeLessThanOrEqual(280);
    }
    expect(io.investigate).not.toHaveBeenCalled();
    expect(io.renderStandard).not.toHaveBeenCalled();
    expect(io.renderBaby).not.toHaveBeenCalled();
  });

  it("preserves the CA source in short and long captions without pinging the account", () => {
    const report: BuildCheckReport = { ...archived,
      contractOrigin: { address: mint, location: "pinned post", handle: "verified_author", venue: "Pump.fun" },
    };
    for (const reply of [prepareBabyReply(report, site), prepareXReportReply(report, config(account), "card-link"),
      prepareXReportReply(report, config(account), "long")]) {
      expect(reply.shortText).toContain("CA from pinned post verified_author");
      expect(reply.longText).toContain("CA from pinned post verified_author");
      expect(reply.shortText).not.toContain("@verified_author");
      expect(reply.shortText.replace(link, "x".repeat(23)).length).toBeLessThanOrEqual(280);
    }
  });

  it("keeps the standard card for an ordinary prompt and renders a separate baby card for the same project", async () => {
    const io = services();
    for (const [command, baby] of [["", false], ["baby", true]] as const) {
      const request = await readRequest(account, command);
      expect(request).toMatchObject({ kind: "scan", baby, scan: { target: mint, contractOrigin: { location: "project post", postId: "99" } } });
      const output = await buildXReplyOutput(request!, config(account), "card-link", io);
      expect(output?.fresh).toBe(true);
      expect(output?.needsPermalink).toBe(true);
      expect(output?.reply.shortText).toContain(link);
      // X shortens the report permalink to a 23-character t.co URL.
      expect(output!.reply.shortText.replace(link, "x".repeat(23)).length).toBeLessThanOrEqual(280);
      expect(output?.card?.toString()).toBe(baby ? "baby" : "standard");
      expect(output?.reply.shortText.includes("BuildCheck Baby")).toBe(baby);
      if (baby) {
        expect(output?.reply.shortText).toMatch(/Found: .+\nStill open: /);
        expect(output?.reply.longText).toContain("What we checked\n");
        expect(output?.reply.longText).toContain("What's still open\n");
      }
    }
    expect(io.renderStandard).toHaveBeenCalledExactlyOnceWith(archived, config(account), "card-link");
    expect(io.renderBaby).toHaveBeenCalledExactlyOnceWith(archived, account.username);
    expect(io.investigate).toHaveBeenCalledTimes(2);
    expect(io.readPublished).not.toHaveBeenCalled();
  });

  it("uses the explicit CA even when the parent discusses a different token", async () => {
    const ca = "0x0000000000000000000000000000000000000042";
    const request = await readRequest(account, "baby " + ca);
    const io = services();
    await buildXReplyOutput(request!, config(account), "compact", io);
    expect(io.investigate).toHaveBeenCalledExactlyOnceWith(ca, expect.objectContaining({
      supplementaryContext: expect.objectContaining({ contractOrigin: expect.objectContaining({ address: ca, location: "request post" }) }),
    }));
    expect(io.renderBaby).toHaveBeenCalledOnce();
  });

  it("falls back to a readable caption with the same card when X rejects long text", async () => {
    const request = await readRequest(account, "baby");
    const output = await buildXReplyOutput(request!, config(account), "card-link", services());
    const calls: { text: string; media: { media_ids: string[] } }[] = [];
    const oauth = { ...config(account), apiKey: "test-key", apiSecret: "test-secret",
      accessToken: "test-token", accessSecret: "test-access-secret" };
    const result = await postPreparedXReportReply(oauth, output!.reply, "101", "501", { blocked: false }, {
      fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(String(init?.body)));
        return calls.length === 1 ? Response.json({ detail: "Your post is too long." }, { status: 422 })
          : Response.json({ data: { id: "111" } });
      },
    });
    expect(result.format).toBe("compact");
    expect(calls.map(call => call.text)).toEqual([output!.reply.longText, output!.reply.shortText]);
    expect(calls.map(call => call.media.media_ids)).toEqual([["501"], ["501"]]);
  });

  it("uses the exact peer bot archive and performs zero new scans", async () => {
    const peer = accounts.find(candidate => candidate.id !== account.id)!;
    const request = await readRequest(account, "baby", peer, "Full report: https://t.co/saved", link);
    expect(request).toEqual({ kind: "report", reportId: archiveId });
    const io = services();
    const output = await buildXReplyOutput(request!, config(account), "compact", io);
    expect(io.readPublished).toHaveBeenCalledExactlyOnceWith(archiveId, site);
    expect(io.investigate).not.toHaveBeenCalled();
    expect(io.renderStandard).not.toHaveBeenCalled();
    expect(io.renderBaby).toHaveBeenCalledExactlyOnceWith(archived, account.username);
    expect(output?.report).toBe(archived);
    expect(output?.fresh).toBe(false);
    expect(output?.reply.shortText).toContain(link);
    expect(output?.reply.longText).toContain(link);
  });
});

describe("saved report and clarification replies", () => {
  const account = accounts[0];
  it("returns only short guidance for an untrusted parent or an expired archive", async () => {
    const spoof = await readRequest(account, "baby", project, "Full report: https://t.co/saved", link);
    expect(spoof).toEqual({ kind: "needs-target", reason: "missing-context" });
    const io = services();
    io.readPublished.mockResolvedValue(null);
    for (const request of [spoof!, { kind: "report", reportId: archiveId } as const]) {
      const output = await buildXReplyOutput(request, config(account), "long", io);
      expect(output).toMatchObject({ fresh: false, needsPermalink: false });
      expect(output?.card).toBeUndefined();
      expect(output?.reply.shortText).toContain("@" + account.username + " baby");
      expect(output?.reply.shortText.length).toBeLessThanOrEqual(280);
    }
    expect(io.readPublished).toHaveBeenCalledTimes(1);
    expect(io.investigate).not.toHaveBeenCalled();
    expect(io.renderStandard).not.toHaveBeenCalled();
    expect(io.renderBaby).not.toHaveBeenCalled();
  });

  it("does not render or reply with a private scan", async () => {
    const io = services();
    io.investigate.mockResolvedValue({ ...archived, shareable: false });
    const request = await readRequest(account, "baby " + mint);
    expect(await buildXReplyOutput(request!, config(account), "compact", io)).toBeNull();
    expect(io.renderBaby).not.toHaveBeenCalled();
  });

  it("reads the configured archive without following redirects, and checks report ID and structure", async () => {
    const read = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true, report: archived }));
    expect(await readPublishedXReport(archiveId, site, read)).toEqual(archived);
    const [url, opts] = read.mock.calls[0];
    expect(String(url)).toBe(site + "/api/buildcheck/report?id=" + archiveId);
    expect(opts?.redirect).toBe("error");
    await expect(readPublishedXReport("invalid", site, read)).rejects.toThrow(/invalid.*id/i);
    expect(read).toHaveBeenCalledTimes(1);
    for (const bad of [{ ...archived, id: "bc_aaaaaa1111" }, { ...archived, browser: {} }]) {
      read.mockResolvedValueOnce(Response.json({ ok: true, report: bad }));
      await expect(readPublishedXReport(archiveId, site, read)).rejects.toThrow(/invalid.*archive/i);
    }
    for (const response of [new Response(null, { status: 410 }), new Response(null, { status: 404 }),
      Response.json({ ok: true, report: { ...archived, shareable: false } })]) {
      read.mockResolvedValueOnce(response);
      expect(await readPublishedXReport(archiveId, site, read)).toBeNull();
    }
    read.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(readPublishedXReport(archiveId, site, read)).rejects.toThrow(/503/);
  });

  it("reads archived Neon/Blob reports with coverScreenshotPath and interactiveProbes into a valid Baby reply", async () => {
    const archivedWithPhase34: BuildCheckReport = {
      ...archived,
      coverScreenshotPath: "https://gtqwg1toepm02sxi.public.blob.vercel-storage.com/buildcheck/shots/" + archiveId + ".jpg",
      browser: {
        ...archived.browser,
        stops: [{
          url: "https://example.org/",
          title: "Example App",
          stepLabel: "Homepage",
          screenshotBase64: "",
          textExcerpt: "",
          outboundGithub: [],
          outboundX: [],
          outboundSolanaAddresses: [],
          outboundEvmAddresses: [],
          networkHosts: ["example.org"],
          xhrCount: 1,
          loadTimeMs: 420,
          hasPlaceholderCopy: false,
          interactiveProbes: [{
            label: "Launch App",
            kind: "link",
            beforeUrl: "https://example.org/",
            afterUrl: "https://example.org/app",
            urlChanged: true,
            newXhrCount: 2,
            domDeltaChars: 420,
            outcome: "navigated",
          }],
        }],
      },
    };
    const read = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true, report: archivedWithPhase34 }));
    const loaded = await readPublishedXReport(archiveId, site, read);
    expect(loaded?.id).toBe(archiveId);
    expect(loaded?.coverScreenshotPath).toContain("blob.vercel-storage.com");
    const reply = prepareBabyReply(loaded!, site);
    expect(reply.shortText).toContain("BuildCheck Baby");
    expect(reply.shortText).toContain(link);
    expect(reply.shortText.replace(link, "x".repeat(23)).length).toBeLessThanOrEqual(280);
  });

  it("produces a real 1200 x 675 baby PNG distinct from the standard PNG", async () => {
    const io = { ...services(), renderBaby: renderBabyCard, renderStandard: renderStandardCard };
    const standard = await readRequest(account, "");
    const baby = await readRequest(account, "baby");
    const first = await buildXReplyOutput(standard!, config(account), "card-link", io);
    const second = await buildXReplyOutput(baby!, config(account), "card-link", io);
    for (const png of [first?.card, second?.card]) {
      expect(png?.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(png!.length).toBeGreaterThan(4096);
    }
    expect(second!.card!.readUInt32BE(16)).toBe(1200);
    expect(second!.card!.readUInt32BE(20)).toBe(675);
    expect(second!.card!.equals(first!.card!)).toBe(false);
  }, 20000);
});
