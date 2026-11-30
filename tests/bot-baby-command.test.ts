import { describe, expect, it, vi } from "vitest";
import {
  fetchBotMentions, planBabyRequest, requestedScanPlan, resolveRequestedScan,
  type XMentionItem, type XReferencedTweetContext,
} from "../worker/x-client";

const accounts = [
  { name: "usesolshield", id: "2120976003053023232" },
  { name: "SolShieldScan", id: "2124709065653923840" },
];
const reportId = "bc_b2fb894fe2";
const reportLink = "https://sol-shield.xyz/buildcheck?report=" + reportId;
const mint = "3dYyBUHav1bc72aFueXuFiofEGgiXr2uXfsvxGXSpump";
const project = { id: "529705057", name: "Try_Hush" };
const pinId = "2123531512956297378";
const parent: XReferencedTweetContext = {
  type: "replied_to", id: "901", authorId: project.id, authorUsername: project.name, text: "Our app is live",
};

function request(account: typeof accounts[number], body: string, ref?: XReferencedTweetContext): XMentionItem {
  const text = "@" + account.name + (body ? " " + body : "");
  return {
    id: "999", text: ref ? "@" + ref.authorUsername + " " + text : text, authorId: "555",
    inReplyToUserId: ref?.authorId, expandedUrls: [], referencedTweets: ref ? [ref] : [],
    visibleReply: ref ? { text, addressedBotId: account.id } : undefined,
  };
}

describe.each(accounts)("X baby commands for @$name", account => {
  const cfg = { botHandle: account.name, bearerToken: "fixture", appPublicUrl: "https://sol-shield.xyz" };
  const plan = (m: XMentionItem) => planBabyRequest(m, account.name, account.id);

  it.each([mint, "0x0000000000000000000000000000000000000042"])("scans a single explicitly supplied address %s", async ca => {
    for (const ref of [undefined, parent]) {
      const m = request(account, "BaBy " + ca, ref);
      expect(requestedScanPlan(m, account.name, account.id)).toBeNull();
      const route = plan(m);
      expect(route?.kind).toBe("scan");
      if (route?.kind !== "scan") throw new Error("Expected baby scan");
      const fetchImpl = vi.fn<typeof fetch>();
      const found = await resolveRequestedScan(route.mention, cfg, account.id, { fetchImpl });
      expect(found).toMatchObject({ target: ca, contractOrigin: { location: "request post", postId: m.id } });
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it("finds a named project's own pinned contract in a standalone post or reply", async () => {
    const fetchImpl: typeof fetch = async url => {
      expect(new URL(String(url)).pathname).toBe("/2/users/by/username/try_hush");
      return Response.json({
        data: { id: project.id, username: project.name, pinned_tweet_id: pinId },
        includes: { tweets: [{ id: pinId, author_id: project.id, text: "CA: " + mint }] },
      });
    };
    for (const ref of [undefined, { ...parent, authorId: "777", authorUsername: "Unrelated", text: "CA: 0x0000000000000000000000000000000000000042" }]) {
      const route = plan(request(account, "baby @TrY_HuSh", ref));
      if (route?.kind !== "scan") throw new Error("Expected explicit project Baby scan");
      const found = await resolveRequestedScan(route.mention, cfg, account.id, { fetchImpl });
      expect(found).toMatchObject({ target: mint, contractOrigin: { location: "pinned post", handle: project.name, postId: pinId } });
    }
  });

  it("drops bot and requester handles, multiple targets, and inherited reply tags", async () => {
    for (const target of ["@USESOLSHIELD", "@SolShieldScan", "@requester", "@Try_Hush @other", "@Try_Hush " + mint, "@bad.name"]) {
      const m = { ...request(account, "baby " + target), authorUsername: "Requester" };
      expect(plan(m)).toBeNull();
      expect(requestedScanPlan(m, account.name, account.id)).toBeNull();
    }
    const inherited = request(account, "baby @Try_Hush", parent);
    expect(plan({ ...inherited, visibleReply: { text: "baby @Try_Hush" } })).toBeNull();
    const route = plan(request(account, "baby @Try_Hush"));
    if (route?.kind !== "scan") throw new Error("Expected explicit project Baby scan");
    for (const id of [route.mention.authorId, ...accounts.map(a => a.id)]) {
      const fetchImpl: typeof fetch = async () => Response.json({ data: { id, username: project.name, description: "CA: " + mint } });
      expect(await resolveRequestedScan(route.mention, cfg, account.id, { fetchImpl })).toBeNull();
    }
  });

  it("resolves the same author's real pinned CA as an ordinary bare tag", async () => {
    const fetchImpl: typeof fetch = async url => {
      const p = new URL(String(url)).pathname;
      if (p === "/2/users/" + project.id) return Response.json({
        data: { id: project.id, username: project.name, pinned_tweet_id: pinId },
      });
      if (p === "/2/tweets/" + pinId) return Response.json({
        data: { id: pinId, author_id: project.id, text: "CA: " + mint },
      });
      throw new Error("Unexpected request " + p);
    };
    const baby = request(account, "baby", parent);
    expect(requestedScanPlan(baby, account.name, account.id)).toBeNull();
    const routed = plan(baby);
    if (routed?.kind !== "scan") throw new Error("Expected a project scan");
    const result = await resolveRequestedScan(routed.mention, cfg, account.id, { fetchImpl });
    const ordinary = await resolveRequestedScan(request(account, "", parent), cfg, account.id, { fetchImpl });
    expect(result).toEqual(ordinary);
    expect(result?.contractOrigin).toMatchObject({ address: mint, postId: pinId, location: "pinned post" });
  });

  it.each(accounts)("reuses the exact archived report in a card posted by @$name", async cardAccount => {
    const text = "@" + cardAccount.name + " @" + account.name + " baby";
    const start = cardAccount.name.length + 2;
    const [m] = await fetchBotMentions(cfg, account.id, "101", { fetchImpl: async () => Response.json({
      data: [{ id: "999", text, author_id: "555", in_reply_to_user_id: cardAccount.id,
        referenced_tweets: [{ type: "replied_to", id: "901" }], display_text_range: [start, text.length],
        entities: { mentions: [{ start, end: start + account.name.length + 1, username: account.name, id: account.id }] } }],
      includes: { users: accounts.map(a => ({ id: a.id, username: a.name })),
        tweets: [{ id: "901", author_id: cardAccount.id, text: "Build integrity 69/100",
          note_tweet: { text: "Full report: https://t.co/report",
            entities: { urls: [{ url: "https://t.co/report", expanded_url: reportLink }] } } }] },
    }) });
    expect(plan(m)).toEqual({ kind: "report", reportId });
    expect(requestedScanPlan(m, account.name, account.id)).toBeNull();
  });

  it("opens the WHOAPED report for a direct Baby reply to the official launch video", async () => {
    const launchId = "2126641504525373602";
    const publisher = accounts[0];
    const text = "@" + publisher.name + " @" + account.name + " baby";
    const start = publisher.name.length + 2;
    const [m] = await fetchBotMentions(cfg, account.id, "101", { fetchImpl: async () => Response.json({
      data: [{ id: "999", text, author_id: "555", in_reply_to_user_id: publisher.id,
        referenced_tweets: [{ type: "replied_to", id: launchId }], display_text_range: [start, text.length],
        entities: { mentions: [{ start, end: start + account.name.length + 1, username: account.name, id: account.id }] } }],
      includes: { users: accounts.map(a => ({ id: a.id, username: a.name })), tweets: [{
        id: launchId, author_id: publisher.id, text: "BuildCheck Baby walkthrough https://t.co/clip https://t.co/quote",
        referenced_tweets: [{ type: "quoted", id: "803" }], attachments: { media_keys: ["7_806"] },
        entities: { urls: [
          { url: "https://t.co/clip", expanded_url: "https://x.com/usesolshield/status/" + launchId + "/video/1" },
          { url: "https://t.co/quote", expanded_url: "https://x.com/other/status/803" },
        ] },
      }] },
    }) });
    expect(plan(m)).toEqual({ kind: "report", reportId: "bc_35714bd87b" });
    const launch = m.referencedTweets[0];
    for (const target of [mint, "@TrY_HuSh"]) {
      const explicit = plan(request(account, "baby " + target, launch));
      if (explicit?.kind !== "scan") throw new Error("Expected explicitly named target to win");
      expect(explicit.mention.text).toBe("@" + account.name + " scan " + target);
    }
    for (const mismatch of [
      { ...launch, id: "803" },
      { ...launch, authorId: accounts[1].id },
      { ...launch, authorId: project.id, authorUsername: publisher.name },
      { ...launch, expandedUrls: [reportLink] },
    ]) expect(plan(request(account, "baby", mismatch))).toEqual({ kind: "needs-target" });
    expect(plan({ ...m, inReplyToUserId: project.id })).toEqual({ kind: "needs-target" });
    expect(plan({ ...m, referencedTweets: [{ ...launch, type: "quoted" }] })).toBeNull();
    const elsewhere = plan(request(account, "baby", { ...parent, expandedUrls: ["https://x.com/usesolshield/status/" + launchId] }));
    expect(elsewhere?.kind).toBe("scan");
  });

  it("requires a direct, identified bot author and one official unambiguous report", () => {
    const botParent = { ...parent, authorId: account.id, authorUsername: account.name };
    for (const url of [
      reportLink.replace("sol-shield.xyz", "sol-shield.xyz.example.com"),
      reportLink.replace("https:", "http:"), reportLink.replace("sol-shield.xyz", "user@sol-shield.xyz"),
      reportLink + "&report=bc_other123", reportLink + "#chunk", reportLink + "&next=elsewhere",
    ]) {
      expect(plan(request(account, "baby", { ...botParent, expandedUrls: [url] }))).toEqual({ kind: "needs-target" });
    }
    const fake = { ...parent, authorUsername: account.name, expandedUrls: [reportLink] };
    expect(plan(request(account, "baby", fake))).toEqual({ kind: "needs-target" });
    expect(plan(request(account, "baby", { ...botParent, expandedUrls: [reportLink, reportLink.replace(reportId, "bc_abc123def4")] })))
      .toEqual({ kind: "needs-target" });
    const m = request(account, "baby", { ...botParent, expandedUrls: [reportLink] });
    expect(plan({ ...m, inReplyToUserId: "445" })).toEqual({ kind: "needs-target" });
    expect(plan({ ...m, referencedTweets: [{ ...m.referencedTweets[0], type: "quoted" }] })).toBeNull();
  });

  it("reuses the exact archived report from Phase 3 clean SEO permalinks and rejects tampered paths", () => {
    const botParent = { ...parent, authorId: account.id, authorUsername: account.name };
    const seoWithSlug = "https://sol-shield.xyz/buildcheck/c/" + reportId + "/verified-build";
    const seoNoSlug = "https://sol-shield.xyz/buildcheck/c/" + reportId;

    expect(plan(request(account, "baby", { ...botParent, expandedUrls: [seoWithSlug] })))
      .toEqual({ kind: "report", reportId });
    expect(plan(request(account, "baby", { ...botParent, expandedUrls: [seoNoSlug] })))
      .toEqual({ kind: "report", reportId });
    // Both legacy and clean SEO links pointing to the same report ID deduplicate cleanly
    expect(plan(request(account, "baby", { ...botParent, expandedUrls: [reportLink, seoWithSlug] })))
      .toEqual({ kind: "report", reportId });

    for (const badSeo of [
      seoWithSlug + "?next=elsewhere",
      seoWithSlug + "#chunk",
      seoWithSlug + "/extra",
      seoWithSlug.replace("https:", "http:"),
      seoWithSlug.replace("sol-shield.xyz", "sol-shield.xyz.example.com"),
      seoWithSlug.replace("sol-shield.xyz", "user@sol-shield.xyz"),
    ]) {
      expect(plan(request(account, "baby", { ...botParent, expandedUrls: [badSeo] }))).toEqual({ kind: "needs-target" });
    }

    // Two distinct report IDs across legacy + SEO URLs remain ambiguous
    expect(plan(request(account, "baby", {
      ...botParent,
      expandedUrls: [reportLink, "https://sol-shield.xyz/buildcheck/c/bc_abc123def4/partial-proof"],
    }))).toEqual({ kind: "needs-target" });
  });

  it("leaves ordinary scans and incidental or inherited mentions alone", () => {
    const regular = request(account, "", { ...parent, text: "CA: " + mint });
    expect(plan(regular)).toBeNull();
    expect(requestedScanPlan(regular, account.name, account.id)?.scan?.target).toBe(mint);
    for (const words of ["scan " + mint, "eli5", "look at this baby", "baby shark", "baby " + mint + " " + mint]) {
      expect(plan(request(account, words, parent))).toBeNull();
    }
    const m = request(account, "baby", parent);
    for (const metadata of [undefined, null, { text: "baby" }, { text: m.visibleReply!.text, addressedBotId: "other" }]) {
      const inherited = { ...m, visibleReply: metadata };
      expect(plan(inherited)).toBeNull();
      expect(requestedScanPlan(inherited, account.name, account.id)).toBeNull();
    }
    const peer = accounts.find(a => a.id !== account.id)!;
    expect(plan({ ...m, authorId: peer.id })).toBeNull();
    expect(plan(request(account, "baby"))).toEqual({ kind: "needs-target" });
  });
});
