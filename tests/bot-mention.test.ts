import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import { buildDeterministicBuildCheck } from "../src/lib/buildcheck/venice-buildcheck";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import {
  canSendDailyReply,
  evaluateMentionGuard,
  getRepliesTodayCount,
  isAuthorRateLimited,
  isTweetProcessed,
  loadBotState,
  recordProcessedMention,
  recordReplySent,
  saveBotState,
} from "../worker/bot-state";
import {
  buildEvidenceCardHtml,
  renderXCardPng,
  escapeHtml,
  loadTokenLogoDataUri,
} from "../worker/card-renderer";
import {
  resolveMentionScan,
  resolveRequestedScan,
  resolveRequestedTarget,
  requestedScanPlan,
  fetchBotMentions,
  fetchBotRecentRepliedMentionIds,
  fetchBotUserId,
  formatBuildCheckReplyTweet,
  maskCryptoAddresses,
  postReplyTweetOnX,
  postPreparedXReportReply,
  prepareXReportReply,
  resolveMentionTarget,
  signOAuth1Header,
  uploadEvidencePngToX,
  XApiError,
  type XBotAuthConfig,
} from "../worker/x-client";

const TEST_OAUTH_CONFIG: XBotAuthConfig = {
  botHandle: "SolShieldScan",
  apiKey: "ck_test",
  apiSecret: "cs_test",
  accessToken: "tk_test",
  accessSecret: "ts_test",
  appPublicUrl: "https://sol-shield.xyz",
};

describe("visible bot tags from the X mentions timeline", () => {
  const ca = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
  const accounts = [
    { username: "usesolshield", id: "99" },
    { username: "SolShieldScan", id: "88" },
  ];
  const header = "@project_alpha @partner_bravo ";
  const hidden = [
    { start: 0, end: 14, username: "project_alpha", id: "42" },
    { start: 15, end: 29, username: "partner_bravo", id: "43" },
  ];

  function reply(account: typeof accounts[number]) {
    const text = header + "@" + account.username;
    return {
      id: "19", text, author_id: "12", in_reply_to_user_id: "42",
      referenced_tweets: [{ type: "replied_to", id: "15" }],
      display_text_range: [30, text.length],
      entities: { mentions: [...hidden, { start: 30, end: text.length, ...account }] },
    };
  }

  async function read(account: typeof accounts[number], raw: Record<string, unknown>, parent = hidden[0]) {
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      expect(init?.method ?? "GET").toBe("GET");
      const requested = new URL(String(url));
      expect(requested.pathname).toBe("/2/users/" + account.id + "/mentions");
      expect(requested.searchParams.get("since_id")).toBe("18");
      return Response.json({
        data: [raw],
        includes: {
          tweets: [{ id: "15", author_id: parent.id, text: "CA: " + ca }],
          users: [...accounts, ...hidden, parent, { id: "12", username: "requester" }],
        },
      });
    });
    const [mention] = await fetchBotMentions({ ...TEST_OAUTH_CONFIG, botHandle: account.username }, account.id, "18", { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    return {
      mention,
      plan: requestedScanPlan(mention, account.username, account.id),
      fields: new URL(String(fetchImpl.mock.calls[0][0])).searchParams.get("tweet.fields")?.split(","),
    };
  }

  it("requests the display range and mention entities from X", async () => {
    const { fields } = await read(accounts[0], reply(accounts[0]));
    expect(fields).toEqual(expect.arrayContaining(["entities", "display_text_range"]));
  });

  it("uses the CA typed by Ben after the visible @SolShieldScan tag on GGNETDEX", async () => {
    const account = { username: "SolShieldScan", id: "2124709065653923840" };
    const parent = { start: 0, end: 9, username: "GGNETDEX", id: "2125936697066303488" };
    const address = "B41wDynVRaPDrQjTMCospcAdd4mUkx9i7Btgacppump";
    const config = { ...TEST_OAUTH_CONFIG, botHandle: account.username };
    const fetchImpl = vi.fn<typeof fetch>(() => { throw new Error("Explicit CA must not need a profile lookup"); });
    for (const id of ["2125963650951192709", "2125963749714444557"]) {
      const { mention } = await read(account, {
        ...reply(account), id, author_id: "1354373756676878337", in_reply_to_user_id: parent.id,
        text: "@GGNETDEX @SolShieldScan " + address, display_text_range: [10, 68],
        entities: { mentions: [parent, { start: 10, end: 24, ...account }] },
      }, parent);
      expect(await resolveRequestedScan(mention, config, account.id, { fetchImpl })).toMatchObject({
        target: address, contractOrigin: { location: "request post", postId: id, address },
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  describe.each(accounts)("routing for @$username", account => {
    it("recognizes one visible CA and bot tag in either order", async () => {
      const evm = "0xDA4283F14B487034B90D865AAC489994F2C680C4";
      for (const visible of ["@" + account.username + "\n" + evm, evm + " @" + account.username]) {
        const raw = reply(account);
        const text = header + visible;
        const start = text.indexOf("@" + account.username);
        const { plan } = await read(account, { ...raw, text, display_text_range: [header.length, text.length],
          entities: { mentions: [...hidden, { ...account, start, end: start + account.username.length + 1 }] },
        });
        expect(plan?.scan?.target).toBe(evm.toLowerCase());
      }
    });

    it("requires an intentionally visible tag and exactly one valid CA", async () => {
      const raw = reply(account);
      const body = (suffix: string) => ({ ...raw, text: raw.text + " " + suffix,
        display_text_range: [header.length, raw.text.length + 1 + suffix.length] });
      const valid = body(ca);
      for (const item of [
        body(ca + " thanks"), body(ca + " " + ca), body("2".repeat(32)), body("https://example.org/" + ca),
        { ...valid, display_text_range: undefined },
        { ...valid, display_text_range: [raw.text.length + 1, valid.text.length] },
        { ...valid, entities: { mentions: hidden } },
        { ...valid, author_id: "42" }, { ...valid, in_reply_to_user_id: "wrong" },
      ]) expect((await read(account, item)).plan).toBeNull();
    });

    it("uses the direct parent's labeled CA when only the bot tag is visible after two auto recipients", async () => {
      const { plan } = await read(account, reply(account));
      expect(plan?.scan?.target).toBe(ca);
    });

    it("ignores a bot tag included only as an automatic reply recipient", async () => {
      const text = "@project_alpha @" + account.username;
      const end = text.length;
      const { plan } = await read(account, {
        ...reply(account), text, display_text_range: [end, end],
        entities: { mentions: [hidden[0], { start: 15, end, ...account }] },
      });
      expect(plan).toBeNull();
    });

    it("ignores visible chatter and a second manually typed account", async () => {
      const raw = reply(account);
      const chatter = raw.text + " thanks";
      for (const item of [
        { ...raw, text: chatter, display_text_range: [30, chatter.length] },
        { ...raw, display_text_range: [15, raw.text.length] },
      ]) expect((await read(account, item)).plan).toBeNull();
    });

    it("requires trustworthy range and entity evidence to accept multiple auto recipients", async () => {
      const raw = reply(account);
      const own = raw.entities.mentions[2];
      for (const item of [
        { ...raw, display_text_range: undefined },
        { ...raw, display_text_range: [31, raw.text.length] },
        { ...raw, display_text_range: [30, raw.text.length + 1] },
        { ...raw, entities: undefined },
        { ...raw, entities: { mentions: hidden } },
        { ...raw, entities: { mentions: [...hidden, { ...own, start: 31 }] } },
        { ...raw, entities: { mentions: [...hidden, { ...own, username: "different" }] } },
        { ...raw, entities: { mentions: [...hidden, { ...own, id: "123" }] } },
      ]) expect((await read(account, item)).plan).toBeNull();
    });

    it("keeps a visible tag bound to another person's direct reply target", async () => {
      const raw = reply(account);
      for (const item of [
        { ...raw, author_id: account.id },
        { ...raw, author_id: "42" },
        { ...raw, in_reply_to_user_id: "123" },
        { ...raw, referenced_tweets: [] },
        { ...raw, referenced_tweets: [{ type: "quoted", id: "15" }] },
        { ...raw, referenced_tweets: [{ type: "retweeted", id: "15" }] },
      ]) expect((await read(account, item)).plan).toBeNull();
    });

    it("leaves an already processed mention ineligible for a second reply", async () => {
      const { mention, plan } = await read(account, reply(account));
      expect(plan?.scan?.target).toBe(ca);
      const state = { processedTweetIds: [] as string[], authorLastRunAt: {}, botUserId: account.id, lastMentionId: null };
      const options = { state, mentionId: mention.id, authorId: mention.authorId, maxMentionAgeMinutes: 30,
        authorCooldownMs: 0, maxRepliesPerDay: 10, nowMs: 1_000_000 };
      expect(evaluateMentionGuard(options)).toEqual({ allow: true });
      recordProcessedMention(state, mention.id, mention.authorId, options.nowMs);
      expect(evaluateMentionGuard(options)).toEqual({ allow: false, reason: "already_processed", recordProcessed: false });
    });
  });
});

describe("project homepage fallback for a bare visible tag", () => {
  const site = "https://example-project.test/";
  const otherSite = "https://example-neighbor.test/";
  const account = "project_alpha";
  const token = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
  const explorer = "https://solscan.io/token/" + token;
  const evmExplorer = "https://etherscan.io/token/0xda4283f14b487034b90d865aac489994f2c680c4";
  const social = "https://x.com/" + account;
  const html = (...links: string[]) => "<html><body>" + links.map(url => '<a href="' + url + '">Link</a>').join("") + "</body></html>";
  const profile = {
    id: "42", username: account, description: "Project updates", pinned_tweet_id: "20",
    url: "https://t.co/profile", entities: { url: { urls: [{ url: "https://t.co/profile", expanded_url: site }] } },
  };
  const pin = { id: "20", author_id: "42", text: "Development notes" };
  const posts = Array.from({ length: 5 }, (_, i) => ({
    id: String(30 + i), author_id: "42", text: i === 4 ? "Website: https://t.co/site" : "Development update",
    entities: { urls: i === 4 ? [{ url: "https://t.co/site", expanded_url: site }] : [] },
  }));
  type Scenario = {
    html?: string; recent?: unknown[]; user?: Record<string, unknown>; pinned?: Record<string, unknown>;
    page?: () => Response;
    parent?: { id: string; author_id: string; username: string; text: string };
    otherRecipient?: { id: string; username: string };
    mentionId?: string; hiddenBot?: boolean; quotedPosts?: unknown[]; unavailablePin?: string;
  };
  async function run(botHandle: string, scenario: Scenario = {}) {
    const botId = botHandle === "usesolshield" ? "99" : "88";
    const parent = scenario.parent ?? { id: "15", author_id: "42", username: account, text: "Release status" };
    const recipients = [{ id: parent.author_id, username: parent.username }];
    if (scenario.otherRecipient) recipients.push(scenario.otherRecipient);
    const holder = recipients.map(user => "@" + user.username + " ").join("");
    const text = holder + "@" + botHandle;
    const mentions = [...recipients, { id: botId, username: botHandle }].map(user => {
      const start = text.indexOf("@" + user.username);
      return { ...user, start, end: start + 1 + user.username.length };
    });
    const trace: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const u = new URL(String(input));
      expect(init?.method ?? "GET").toBe("GET");
      expect(u.origin).toBe("https://api.x.com");
      trace.push(u.pathname);
      if (u.pathname === "/2/users/" + botId + "/mentions") return Response.json({
        data: [{ id: scenario.mentionId ?? "55", text, author_id: "11", in_reply_to_user_id: parent.author_id,
          display_text_range: [scenario.hiddenBot ? text.length : holder.length, text.length],
          referenced_tweets: [{ type: "replied_to", id: parent.id }], entities: { mentions } }],
        includes: { tweets: [parent], users: [...recipients, { id: "11", username: "requester" }] },
      });
      if (u.pathname === "/2/users/" + parent.author_id) return Response.json({
        data: { ...profile, id: parent.author_id, username: parent.username, ...scenario.user },
        includes: { tweets: scenario.unavailablePin ? [] : [{ ...pin, ...scenario.pinned }] },
      });
      if (scenario.unavailablePin && u.pathname === "/2/tweets/" + scenario.unavailablePin) {
        return Response.json({ errors: [{ type: "https://api.x.com/2/problems/resource-not-found" }] }, { status: 404 });
      }
      if (u.pathname === "/2/users/" + parent.author_id + "/tweets") {
        expect(u.searchParams.get("exclude")).toBe("replies,retweets");
        expect(u.searchParams.get("max_results")).toBe("5");
        return Response.json({ data: scenario.recent ?? posts, includes: { tweets: scenario.quotedPosts ?? [] } });
      }
      throw new Error("Unexpected off-fixture X API request");
    };
    const fetchProjectHomepage = vi.fn(async (url: string, init: RequestInit) => {
      trace.push(url);
      expect(url).toBe(site);
      expect(init.method ?? "GET").toBe("GET");
      expect(new Headers(init.headers).has("Authorization")).toBe(false);
      return scenario.page?.() ?? new Response(scenario.html ?? html(social, explorer), { headers: { "content-type": "text/html" } });
    });
    const transport = { fetchImpl, fetchProjectHomepage, maxRateLimitRetries: 0 };
    const config = { ...TEST_OAUTH_CONFIG, botHandle };
    const [item] = await fetchBotMentions(config, botId, "54", transport);
    const found = await resolveRequestedScan(item, config, botId, transport);
    return { found, trace, fetchProjectHomepage };
  }

  it.each(["usesolshield", "SolShieldScan"])("uses a corroborated page with a reciprocal social link and one explorer token for @%s", async bot => {
    const { found, trace } = await run(bot);
    expect(found).toMatchObject({ target: token, contractOrigin: { address: token, location: "captured page", handle: account, venue: "token explorer" } });
    expect(found?.extraText).toContain(site);
    expect(trace).toEqual(["/2/users/" + (bot === "usesolshield" ? "99" : "88") + "/mentions", "/2/users/42", "/2/users/42/tweets", site]);
  });

  describe("Hush mobile app reply", () => {
    const home = "https://tryhush.site/";
    const owner = "529705057";
    const profileLink = { url: "https://t.co/CvKJ6f8uNA", expanded_url: "http://tryhush.site" };
    const product = { url: "https://t.co/qk4LtnbnYd", expanded_url: "https://tryhush.site", start: 129, end: 152 };
    const attachment = { url: "https://t.co/wvuIlaNhED", expanded_url: "https://twitter.com/try_hush/status/2126051230547955716", start: 153, end: 176 };
    const commentary = "If your new here,  \n\nCheck our product, use our product and give us some feedback" +
      "\n\nOur main priority will always be the product\n\n" + product.url;
    const post = {
      id: "2126053350978339142", author_id: owner, text: commentary + " " + attachment.url,
      display_text_range: [0, 152], referenced_tweets: [{ type: "quoted", id: "2126051230547955716" }],
      entities: { urls: [product, attachment] },
    };
    const fixture: Scenario = {
      mentionId: "2126384849078628670",
      parent: { id: "2126315985770823686", author_id: owner, username: "Try_Hush",
        text: "Update on the Solana mobile app. The app is already complete, you can view the demo here" },
      otherRecipient: { username: "solanamobile", id: "1536816010375974913" },
      user: { description: "Leave no trace. " + profileLink.url, url: profileLink.url,
        entities: { url: { urls: [profileLink] }, description: { urls: [profileLink] } },
        pinned_tweet_id: "2123531512956297378" },
      unavailablePin: "2123531512956297378", recent: [post],
    };

    it.each(["usesolshield", "SolShieldScan"])("resolves the website when @%s is visibly tagged and the pin is unavailable", async bot => {
      const { found, trace } = await run(bot, fixture);
      expect(found).toMatchObject({ target: home, source: "project website" });
      expect(found?.contractOrigin).toBeUndefined();
      expect(found?.extraText).toContain(post.id);
      expect(trace).toEqual(["/2/users/" + (bot === "usesolshield" ? "99" : "88") + "/mentions",
        "/2/users/" + owner, "/2/tweets/" + fixture.unavailablePin, "/2/users/" + owner + "/tweets"]);
    });

    it.each(["usesolshield", "SolShieldScan"])("skips an inherited @%s without a profile lookup", async bot => {
      const { found, trace } = await run(bot, { ...fixture, hiddenBot: true });
      expect(found).toBeNull();
      expect(trace).toEqual(["/2/users/" + (bot === "usesolshield" ? "99" : "88") + "/mentions"]);
    });

    const autoQuote = {
      ...post, text: "Worth a look " + attachment.url, display_text_range: [0, 12],
      entities: { urls: [{ ...attachment, start: 13, end: 36 }] },
    };
    it.each([
      ["only the quoted post contains the project URL", autoQuote],
      ["a homepage entity is missing from the author's text", { ...autoQuote, entities: { urls: [...autoQuote.entities.urls, product] } }],
      ["a homepage entity's offsets do not match its text", { ...post, entities: { urls: [{ ...product, start: 128 }, attachment] } }],
      ["the commentary was published by a different author", { ...post, author_id: "1234" }],
      ["the website link is outside the displayed commentary", { ...post, display_text_range: [0, 127] }],
      ["the entity points to a different host", { ...post, entities: { urls: [{ ...product, expanded_url: otherSite }, attachment] } }],
      ["the only corroborating URL embeds credentials", { ...post, entities: { urls: [{ ...product, expanded_url: "https://user:pass@tryhush.site" }, attachment] } }],
    ])("declines the site when %s", async (_label, recent) => {
      const { found, fetchProjectHomepage } = await run("usesolshield", { ...fixture, recent: [recent],
        quotedPosts: [{ id: post.referenced_tweets[0].id, author_id: owner, text: "Try " + home }] });
      expect(found).toBeNull();
      expect(fetchProjectHomepage).not.toHaveBeenCalled();
    });

    it("keeps conflicting mint claims in original project posts unresolved even with an official website", async () => {
      const { found, fetchProjectHomepage } = await run("usesolshield", {
        ...fixture, recent: [post,
          { id: "44", author_id: owner, text: "Our token: " + explorer },
          { id: "45", author_id: owner, text: "Our token: " + evmExplorer }],
      });
      expect(fetchProjectHomepage).not.toHaveBeenCalled();
      expect(found).toBeNull();
    });
  });

  it.each(["ecosystem", "bridge"])("treats the author's /%s post as corroboration and fetches only the profile homepage", async section => {
    const link = site + section;
    const recent = section === "ecosystem"
      ? [{ ...posts[4], entities: { urls: [{ url: "https://t.co/site", expanded_url: link }] } }]
      : [{ id: "35", author_id: "42", text: "Read " + link }];
    const { found, trace } = await run("usesolshield", { recent });
    expect(found?.target).toBe(token);
    expect(trace).toEqual(["/2/users/99/mentions", "/2/users/42", "/2/users/42/tweets", site]);
  });

  it("declines off-origin, credentialed and redirect links as corroboration", async () => {
    for (const link of [
      otherSite + "bridge", "https://news.example-project.test/bridge", "https://example-project.test.example-neighbor.test/bridge",
      "https://example-project.test:8443/bridge", "https://user:pass@example-project.test/bridge",
      "http://example-project.test/bridge", site + "redirect?url=" + encodeURIComponent(otherSite),
    ]) {
      const recent = [{ id: "35", author_id: "42", text: "Read https://t.co/site",
        entities: { urls: [{ url: "https://t.co/site", expanded_url: link }] } }];
      const { found, fetchProjectHomepage } = await run("usesolshield", { recent });
      expect(found, link).toBeNull();
      expect(fetchProjectHomepage, link).not.toHaveBeenCalled();
    }
  });

  it("requires the profile itself to publish the root even when its own posts publish a section", async () => {
    const link = site + "bridge";
    const { found, fetchProjectHomepage } = await run("usesolshield", {
      user: { url: link, entities: {} }, recent: [{ id: "35", author_id: "42", text: "Read " + link }],
    });
    expect(found).toBeNull();
    expect(fetchProjectHomepage).not.toHaveBeenCalled();
  });

  it("skips the landing page if a different account or site supplied the corroborating post", async () => {
    const landing = posts[4];
    for (const recent of [
      [],
      [{ ...landing, author_id: "13" }],
      [{ ...landing, referenced_tweets: [{ type: "quoted", id: "11" }] }],
      [{ ...landing, entities: { urls: [{ url: "https://t.co/site", expanded_url: otherSite }] } }],
      [...posts.slice(0, 4), posts[0], landing],
    ]) {
      const { found, fetchProjectHomepage } = await run("usesolshield", { recent });
      expect(found).toBeNull();
      expect(fetchProjectHomepage).not.toHaveBeenCalled();
    }
  });

  it("requires the profile to belong to the direct parent's author ID", async () => {
    const { found, trace } = await run("usesolshield", { user: { id: "77" } });
    expect(found).toBeNull();
    expect(trace).toEqual(["/2/users/99/mentions", "/2/users/42"]);
  });

  it.each([
    ["missing reciprocal account", html(explorer)],
    ["wrong reciprocal account", html("https://x.com/another_author", explorer)],
    ["social post instead of an account", html(social + "/status/123", explorer)],
    ["unlinked social text", "<p>" + social + "</p>" + html(explorer)],
    ["multiple different token links", html(social, explorer, evmExplorer)],
    ["one address on two distinct EVM networks", html(social, evmExplorer, evmExplorer.replace("etherscan.io", "basescan.org"))],
    ["unrecognized token venue", html(social, "https://another-explorer.test/token/" + token)],
    ["wrong address format for the explorer", html(social, "https://etherscan.io/token/" + token)],
    ["wallet account link", html(social, "https://solscan.io/account/" + token)],
  ])("declines a fetched homepage with %s", async (_label, body) => {
    const { found, fetchProjectHomepage } = await run("usesolshield", { html: body });
    expect(fetchProjectHomepage).toHaveBeenCalledTimes(1);
    expect(found).toBeNull();
  });

  it("keeps conflicting token claims on X unresolved even if the homepage links one token", async () => {
    const { found, fetchProjectHomepage } = await run("usesolshield", {
      user: { description: "CA: " + token }, pinned: { text: "Our CA: 0xda4283f14b487034b90d865aac489994f2c680c4" },
    });
    expect(found).toBeNull();
    expect(fetchProjectHomepage).not.toHaveBeenCalled();
  });

  it("declines redirects, non-HTML, and an incomplete or oversized landing page", async () => {
    const evidence = html(social, explorer);
    for (const page of [
      () => new Response(null, { status: 302, headers: { location: otherSite } }),
      () => new Response(evidence, { headers: { "content-type": "text/plain" } }),
      () => new Response(evidence + " ".repeat(128 * 1024), { headers: { "content-type": "text/html" } }),
      () => { throw new Error("Landing page unavailable"); },
    ]) {
      const { found, fetchProjectHomepage } = await run("usesolshield", { page });
      expect(fetchProjectHomepage).toHaveBeenCalledTimes(1);
      expect(found).toBeNull();
    }
  });
});

describe("sending a detailed report reply", () => {
  const draft = { longText: "Evidence ".repeat(60), shortText: "Compact report" };
  const accepted = () => Response.json({ data: { id: "900" } });
  const payload = (text: string) => ({text, reply:{in_reply_to_tweet_id:"123"}, media:{media_ids:["456"]}});

  it.each(["usesolshield", "SolShieldScan"])("sends one detailed reply with the card for @%s", async botHandle => {
    const sent: unknown[] = [];
    const result = await postPreparedXReportReply({...TEST_OAUTH_CONFIG, botHandle}, draft, "123", "456", {blocked:false}, {
      fetchImpl: async (_url, init) => { sent.push(JSON.parse(String(init?.body))); return accepted(); },
    });
    expect(sent).toEqual([payload(draft.longText)]);
    expect(result).toEqual({tweetId:"900",format:"detailed"});
  });

  it("uses the same card and target when X rejects the length, then remembers that account's limit", async () => {
    const guard = {blocked:false};
    const sent: unknown[] = [];
    const io = {fetchImpl: async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return sent.length === 1 ? Response.json({errors:[{parameters:{text:[draft.longText]},message:"Your post is too long."}]},{status:422}) : accepted();
    }};
    for (let i=0;i<2;i++) expect((await postPreparedXReportReply(TEST_OAUTH_CONFIG,draft,"123","456",guard,io)).format).toBe("compact");
    expect(sent).toEqual([payload(draft.longText),payload(draft.shortText),payload(draft.shortText)]);
    expect(guard.blocked).toBe(true);
  });

  it.each([403,429,503])("does not send a second request for unrelated HTTP %i", async status => {
    const guard = {blocked:false};
    const attempt = vi.fn(async () => Response.json({detail:"You are not permitted to post in this conversation."},{status}));
    await expect(postPreparedXReportReply(TEST_OAUTH_CONFIG,draft,"123","456",guard,{fetchImpl:attempt})).rejects.toMatchObject({status});
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(guard.blocked).toBe(false);
  });
});

describe("main account scan routing", () => {
  const sol = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
  const evm = "0xda4283f14b487034b90d865aac489994f2c680c4";
  const config = { ...TEST_OAUTH_CONFIG, botHandle: "usesolshield" };
  const mention = (text: string) => ({ id: "18", authorId: "11", text, expandedUrls: [],
    referencedTweets: [{ type: "replied_to" as const, id: "15", authorId: "29", text: "CA: " + sol }] });
  const io = { fetchImpl: vi.fn<typeof fetch>(() => {throw new Error("Unexpected lookup");}) };
  const lewisCa = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
  it.each([[lewisCa, lewisCa], ["@usesolshield " + lewisCa, lewisCa], ["@UseSolShield\n" + evm, evm]])(
    "accepts a single CA in a direct reply to the main account: %s", async (text, expected) => {
      const item = { ...mention(text), inReplyToUserId: "29" };
      expect((await resolveRequestedScan(item, config, "29", io))?.target).toBe(expected);
      expect(await resolveRequestedScan(item, TEST_OAUTH_CONFIG, "88", io)).toBeNull();
      expect(io.fetchImpl).not.toHaveBeenCalled();
    });
  it("uses the direct parent rather than the thread, handle or quote for CA-only requests", async () => {
    const item = { ...mention("@usesolshield " + lewisCa), inReplyToUserId: "29" };
    for (const other of [
      { ...item, authorId: "29" }, { ...item, inReplyToUserId: "66" }, { ...item, referencedTweets: [] },
      { ...item, referencedTweets: [{ type: "replied_to" as const, id: "21", authorId: "66" }] },
      { ...item, referencedTweets: [{ type: "quoted" as const, id: "15", authorId: "29" }] },
      { ...item, expandedUrls: ["https://example.org"] }, { ...item, text: "@someone " + lewisCa },
      { ...item, text: lewisCa + " " + evm }, { ...item, text: "thoughts on " + lewisCa },
      { ...item, text: "2".repeat(32) },
    ]) expect(await resolveRequestedScan(other, config, "29", io)).toBeNull();
    expect(io.fetchImpl).not.toHaveBeenCalled();
  });
  it.each([
    ["@usesolshield scan " + sol, sol], ["@someone @UseSolShield scan CA: " + evm, evm],
    ["@usesolshield @usesolshield scan\n" + sol, sol],
  ])("routes an explicit address to the main account: %s", async (text, expected) => {
    expect((await resolveRequestedScan(mention(text), config, "29", io))?.target).toBe(expected);
    expect(await resolveRequestedScan(mention(text), TEST_OAUTH_CONFIG, "88", io)).toBeNull();
  });
  it.each([sol, "@usesolshield " + sol, "@usesolshield scan", "@SolShieldScan scan " + sol,
    "@usesolshield scan " + sol + " " + evm, "@usesolshield scan @other @unrelated",
    "@usesolshield scan https://example.org", "@usesolshield scan " + "2".repeat(32)])(
    "skips other replies without checking a parent or profile: %s", async text => {
      expect(await resolveRequestedScan(mention(text), config, "29", io)).toBeNull();
      expect(io.fetchImpl).not.toHaveBeenCalled();
    });
  it("ignores self posts and reposts", async () => {
    const item = mention("@usesolshield scan " + sol);
    expect(await resolveRequestedScan({ ...item, authorId: "29" }, config, "29", io)).toBeNull();
    expect(await resolveRequestedScan({ ...item, referencedTweets: [{ id: "10", type: "retweeted" }] }, config, "29", io)).toBeNull();
  });
});

describe("contract discovery from a requested post's author", () => {
  const ca = "DhLqheMQTimWUHdiQ2NR4jdLuhnrxHmFJ2ofMpdipump";
  const evm = "0xda4283f14b487034b90d865aac489994f2c680c4";
  const parent = { type: "replied_to" as const, id: "15", authorId: "42", text: "Stream tomorrow" };
  const request = { id: "19", text: "@stake_fast @SolShieldScan scan", authorId: "12", inReplyToUserId: "42",
    expandedUrls: [], referencedTweets: [parent] };
  const user = { id: "42", username: "stake_fast" };
  function route(...responses: unknown[]) {
    const urls: URL[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(init?.method || "GET").toBe("GET");
      urls.push(new URL(String(input)));
      if (!responses.length) throw new Error("Unexpected lookup");
      const next = responses.shift();
      return next instanceof Response ? next : Response.json(next);
    };
    return { urls, fetchImpl, maxRateLimitRetries: 0 };
  }
  it.each(["usesolshield", "SolShieldScan"])("scans a verified direct reply tagged only with @%s", async botHandle => {
    const config = { ...TEST_OAUTH_CONFIG, botHandle };
    const post = { ...parent, text: "Hidden is live on Solana.", authorUsername: "gohiddenfun" };
    const profile = { id: post.authorId, username: post.authorUsername, description: "Official CA: " + ca };
    for (const text of ["@" + botHandle, "@GoHiddenFun\n@" + botHandle.toUpperCase()]) {
      const item = { ...request, text, referencedTweets: [post] };
      const io = route({ data: profile });
      expect(await resolveRequestedScan(item, config, "99", io)).toMatchObject({
        target: ca, contractOrigin: { location: "bio", handle: "gohiddenfun" },
      });
      expect(io.urls.map(url => url.pathname)).toEqual(["/2/users/42"]);
      const direct = { ...item, referencedTweets: [{ ...post, text: "Official CA: " + ca }] };
      expect(await resolveRequestedScan(direct, config, "99", route())).toMatchObject({
        target: ca, contractOrigin: { location: "project post", postId: post.id },
      });
    }
  });
  it("keeps tag-only chatter, mixed recipients, quotes and unsolicited contexts out of the worker", async () => {
    const post = { ...parent, authorUsername: "gohiddenfun", text: "CA: " + ca };
    const item = { ...request, text: "@usesolshield", referencedTweets: [post] };
    const config = { ...TEST_OAUTH_CONFIG, botHandle: "usesolshield" };
    for (const invalid of [
      {...item, text:"gm @usesolshield"}, {...item, text:"@usesolshield thanks"}, {...item, text:"@other @usesolshield"},
      {...item, text:"@SolShieldScan @usesolshield"}, {...item, text:"@usesolshield @SolShieldScan"},
      {...item, referencedTweets:[]}, {...item, inReplyToUserId:"wrong"}, {...item, authorId:post.authorId},
      {...item, authorId:"99"}, {...item, authorId:undefined}, {...item, inReplyToUserId:undefined},
      {...item, referencedTweets:[{...post, type:"quoted" as const}]},
      {...item, referencedTweets:[post,{...post, type:"quoted" as const}]},
      {...item, referencedTweets:[{...post, authorUsername:"SolShieldScan"}]},
      {...item, expandedUrls:["https://example.org"]},
    ]) expect(await resolveRequestedScan(invalid, config, "99", route())).toBeNull();
  });
  it("never turns an ambiguous tag-only reply or a link to an unrelated website into a report", async () => {
    const item = { ...request, text: "@usesolshield", referencedTweets: [{ ...parent, text: "Read https://example.org/blog" }] };
    const config = { ...TEST_OAUTH_CONFIG, botHandle: "usesolshield" };
    expect(await resolveRequestedScan(item, config, "99", route({data:user},{data:[]}))).toBeNull();
    expect(await resolveRequestedScan(item, config, "99", route({data:{...user,description:"CA: " + ca + " CA: " + evm}}))).toBeNull();
  });
  it("finds Stake Fast's cashtag-labeled mint from its own bio with one read", async () => {
    const io = route({ data: { ...user, description: "Powered by $STKFST: " + ca + "\nBuilt by @other" } });
    const scan = await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", io);
    expect(scan).toMatchObject({ target: ca, source: "bio", contractOrigin: { address: ca, location: "bio", handle: "stake_fast" } });
    expect(io.urls.map(url => url.pathname)).toEqual(["/2/users/42"]);
  });
  it("reads a pinned long post and rejects conflicts across the bio and pin", async () => {
    const pin = { id: "57", author_id: "42", text: "Read more", note_tweet: { text: "Our CA: " + evm } };
    for (const [description, expected] of [["", evm], ["CA: " + ca, undefined], ["CA: " + evm.toUpperCase().replace("0X", "0x"), evm]]) {
      const io = route({ data: { ...user, description, pinned_tweet_id: "57" }, includes: { tweets: [pin] } });
      expect((await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", io))?.target).toBe(expected);
    }
  });
  it("returns two labeled CA options from the bio and pinned post without selecting a mint", async () => {
    const pin = { id: "57", author_id: "42", text: "Official CA: " + evm };
    const result = await resolveRequestedTarget(request, TEST_OAUTH_CONFIG, "99", route({
      data: { ...user, description: "CA: " + ca, pinned_tweet_id: "57" },
      includes: { tweets: [pin] },
    }));
    expect(result).toEqual({ kind: "ambiguous", more: false, candidates: [
      { address: ca, source: "bio" }, { address: evm, source: "pinned post" },
    ] });
  });
  it("checks five recent original posts and rejects conflicting candidates", async () => {
    const recent = { id: "24", author_id: "42", text: "https://t.co/example", entities: {
      urls: [{ expanded_url: "https://pump.fun/coin/" + ca }] } };
    const others = [
      { ...recent, author_id: "77", text: "CA: " + evm },
      { ...recent, referenced_tweets: [{type: "quoted", id: "55"}], text: "CA: " + evm },
    ];
    const io = route({ data: user }, { data: [...others, recent] });
    expect(await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", io)).toMatchObject({
      target: ca, source: "recent original post",
    });
    expect(io.urls[1].searchParams.get("exclude")).toBe("replies,retweets");
    const empty = route({ data: user }, { data: [{ id: "25", author_id: "42", text: "GM" }, recent] });
    expect((await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", empty))?.target).toBe(ca);
    const mixed = route({ data: user }, { data: [{ id: "25", author_id: "42", text: "CA: " + evm }, recent] });
    expect(await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", mixed)).toBeNull();
  });
  it("requires a matching token and project account before using an unlabeled address", async () => {
    for (const [base, account, expected] of [[ca, "stake_fast", ca], [evm, "stake_fast", undefined], [ca, "other", undefined]]) {
      const io = route({ data: { ...user, description: ca } }, { pairs: [{
        baseToken: { address: base }, info: { socials: [{ url: "https://x.com/" + account }] },
      }] });
      expect((await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", io))?.target).toBe(expected);
      expect(io.urls[1].hostname).toBe("api.dexscreener.com");
    }
  });
  it("never uses a generic website, wallet label, or another author's pinned post as a CA", async () => {
    const io = route({ data: { ...user, description: "Tips: " + ca, pinned_tweet_id: "59",
      entities: { url: { urls: [{ expanded_url: "https://example.org/" + ca }] } } },
      includes: { tweets: [{ id: "59", author_id: "31", text: "CA: " + evm }] } }, { data: [] });
    expect(await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", io)).toBeNull();
  });
  it("avoids profile reads for direct targets, unrelated tags, self-replies, or chatter", async () => {
    const io = route();
    expect((await resolveRequestedScan({ ...request, text: "@SolShieldScan scan " + ca }, TEST_OAUTH_CONFIG, "99", io))?.target).toBe(ca);
    expect((await resolveRequestedScan({ ...request, referencedTweets: [{ ...parent, text: "CA: " + evm }] }, TEST_OAUTH_CONFIG, "99", io))?.target).toBe(evm);
    for (const mention of [{ ...request, text: "@SolShieldScan gm" }, { ...request, text: "@SolShieldScan scan @someone @second" },
      { ...request, referencedTweets: [] }, { ...request, authorId: "42" },
      { ...request, referencedTweets: [{ ...parent, authorId: "99" }] },
      { ...request, referencedTweets: [parent, { ...parent, type: "quoted" as const, authorId: "72" }] }]) {
      expect(await resolveRequestedScan(mention, TEST_OAUTH_CONFIG, "99", io)).toBeNull();
    }
    expect(io.urls).toHaveLength(0);
  });
  it("skips unavailable and protected profiles and propagates throttling for retry", async () => {
    for (const payload of [new Response(null, {status: 404}), { data: { ...user, protected: true, description: "CA: " + ca } }]) {
      expect(await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", route(payload))).toBeNull();
    }
    await expect(resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", route(new Response(null, {status: 429})))).rejects.toMatchObject({status: 429});
  });
  it.each(["SolShieldScan", "usesolshield"])("resolves explicit and reply-based profile requests for @%s", async botHandle => {
    const config = { ...TEST_OAUTH_CONFIG, botHandle };
    for (const [text, path] of [["@" + botHandle + " scan @stake_fast", "/2/users/by/username/stake_fast"],
      ["@stake_fast @" + botHandle + " scan", "/2/users/42"]]) {
      const io = route({ data: { ...user, description: "CA: " + ca } });
      expect((await resolveRequestedScan({ ...request, text }, config, "99", io))?.target).toBe(ca);
      expect(io.urls[0].pathname).toBe(path);
    }
  });
  it.each(["ponsfamily.com/launchpad/", "robin.etherscan.io/token/", "robinhoodchain.blockscout.com/token/"])(
    "reads a Robinhood CA from an explicit token URL on %s", async path => {
      const address = "0x39dbed3a2bd333467115de45665cc57f813c4571";
      const io = route({ data: { ...user, description: "Our launch: https://" + path + address } });
      expect(await resolveRequestedScan(request, TEST_OAUTH_CONFIG, "99", io)).toMatchObject({ target: address, source: "bio",
        contractOrigin: { address, location: "bio", venue: path.startsWith("ponsfamily") ? "Pons" : "token explorer" } });
  });
  it.each(["usesolshield", "SolShieldScan"])("uses the Raydium mint field for @%s and ignores pool IDs and referrers", async botHandle => {
    const config = { ...TEST_OAUTH_CONFIG, botHandle };
    const text = "@" + botHandle + " scan";
    const quote = "So11111111111111111111111111111111111111112";
    const launch = "https://raydium.io/launchpad/token/?referrer=" + quote + "&mint=" + ca;
    const scan = (url: string) => ({ ...request, text, referencedTweets: [{ ...parent, text: url }] });
    expect(await resolveRequestedScan(scan(launch), config, "99", route())).toMatchObject({ target: ca,
      contractOrigin: { location: "project post", postId: parent.id, venue: "Raydium" } });
    const pool = "https://raydium.io/liquidity/increase/?pool_id=" + ca;
    for (const link of [pool, launch + "&mint=" + quote]) {
      expect(await resolveRequestedScan(scan(link), config, "99", route({data: user}, {data: []}))).toBeNull();
    }
  });
  it.each(["usesolshield", "SolShieldScan"])("prefers the project CA and can check the PDAO parent website on @%s", async botHandle => {
    const text = "@privateDAOOS @" + botHandle;
    const site = "https://Pdaowallet.com";
    const item = { ...request, text: text + " scan", referencedTweets: [{ ...parent, text: "Welcome to $PDAO Wallet https://t.co/example", expandedUrls: [site] }] };
    const config = { ...TEST_OAUTH_CONFIG, botHandle };
    const noCa = route({data:user}, {data:[]});
    expect(await resolveRequestedScan(item,config,"99",noCa)).toMatchObject({target:site});
    expect((await resolveRequestedScan(item,config,"99",route({data:{...user,description:"CA: "+ca}})))?.target).toBe(ca);
    expect(await resolveRequestedScan({...item,text},config,"99",route())).toBeNull();
  });
});

describe("@SolShieldScan X Bot Mention Resolution & Safety", () => {
  const project = "https://github.com/Blanksite/solshield";
  const parent = { type: "replied_to" as const, id: "101", authorId: "22", text: project };
  const request = (text: string) => resolveMentionScan({
    id: "102", text, expandedUrls: [], referencedTweets: [parent],
  }, "SolShieldScan", "77");
  it.each([
    "@SolShieldScan", "@founder @SolShieldScan", "@SolShieldScan please",
    "@SolShieldScan " + project, "@usesolshield scan " + project,
    "@solshieldcheck scan " + project, "@SolShieldScanFan scan " + project,
    "@SolShieldScan thanks for the scan", "@SolShieldScan don't scan " + project,
    "@SolShieldScan scan is expensive", "they said @SolShieldScan scan " + project,
    "@SolShieldScan @someone scan " + project, "@SolShieldScan scan @somebody",
    "@SolShieldScan scan https://x.com/somebody", "@SolShieldScan scan https://x.com/somebody/status/123456789",
    "https://example.org/@SolShieldScan scan", "@SolShieldScan check out " + project,
  ])("skips ambiguous or misdirected request %s even when the parent has a project", text => {
    expect(request(text)).toBeNull();
  });
  it.each(["@SolShieldScan scan " + project, "@solshieldscan please audit this",
    "@founder @SolShieldScan cek proyek ini", "please scan " + project + " @SolShieldScan?"])(
    "accepts an explicit scan directed to the configured account: %s", text => {
      expect(request(text)?.target).toBe(project);
    });
  it("accepts address-first requests with explicit intent, including X's inherited reply handle", () => {
    const mint = "AFkMcpbnwEg328181CCresbTTG52DexwKM7FFo9Hpump";
    const contract = "0x6982508145454ce325ddbe47a25d4ec3d2311933";
    expect(request(mint + "\n@SolShieldScan scan")?.target).toBe(mint);
    expect(request("@SolShieldScan " + mint + " @SolShieldScan scan")?.target).toBe(mint);
    expect(request(contract + " @solshieldscan cek")?.target).toBe(contract);
    expect(request(mint + " @SolShieldScan")).toBeNull();
    expect(request(mint + " @someone scan")).toBeNull();
    expect(request(mint + " @SolShieldScan don't scan")).toBeNull();
  });

  it("requires the authenticated account to match even if a public lookup would succeed", async () => {
    const urls: string[] = [];
    await expect(fetchBotUserId(TEST_OAUTH_CONFIG, {fetchImpl: async url => {
      urls.push(String(url));
      return Response.json({data: {id: "88", username: "usesolshield"}});
    }})).rejects.toThrow(/does not match/);
    expect(urls).toEqual(["https://api.x.com/2/users/me"]);
  });
  it("extracts direct mint CA or GitHub link from mention before falling back to parent", () => {
    const directCa = resolveMentionTarget({
      id: "2001",
      text: "@SolShieldScan pls audit CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      expandedUrls: [],
      referencedTweets: [
        { type: "replied_to", id: "1999", text: "Check https://example-other.xyz" },
      ],
    });
    expect(directCa).toBe("CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx");

    const directEvmRobinhood = resolveMentionTarget({
      id: "2001b",
      text: "@SolShieldScan audit this coin 0x6982508145454ce325ddbe47a25d4ec3d2311933",
      expandedUrls: [],
      referencedTweets: [],
    });
    expect(directEvmRobinhood).toBe("0x6982508145454ce325ddbe47a25d4ec3d2311933");

    const fromRobinhoodBlockscout = resolveMentionTarget({
      id: "2001c",
      text: "@SolShieldScan check https://robinhoodchain.blockscout.com/address/0x1234567890123456789012345678901234567890",
      expandedUrls: ["https://robinhoodchain.blockscout.com/address/0x1234567890123456789012345678901234567890"],
      referencedTweets: [],
    });
    expect(fromRobinhoodBlockscout).toBe("0x1234567890123456789012345678901234567890");

    const fromParentRepo = resolveMentionTarget({
      id: "2002",
      text: "@SolShieldScan cek repo ini",
      expandedUrls: [],
      referencedTweets: [
        {
          type: "replied_to",
          id: "1998",
          text: "Shipping v2 today!",
          expandedUrls: ["https://github.com/Blanksite/solshield"],
        },
      ],
    });
    expect(fromParentRepo).toBe("https://github.com/Blanksite/solshield");

    const fallbackParentPost = resolveMentionTarget({
      id: "2003",
      text: "@SolShieldScan check this post",
      expandedUrls: [],
      referencedTweets: [
        {
          type: "quoted",
          id: "1899123456789012345",
          text: "No URLs inside this quoted claim.",
          expandedUrls: [],
        },
      ],
    });
    expect(fallbackParentPost).toBeNull();
  });

  it("skips requests to inspect a person or a social post without a project", () => {
    for (const target of ["@someone", "https://x.com/someone", "https://x.com/someone/status/2124498237579309404"]) {
      expect(resolveMentionTarget({ id: "1", text: "@SolShieldScan scan " + target,
        expandedUrls: [], referencedTweets: [] })).toBeNull();
    }
  });

  it("ignores bare mentions with no links and no parent tweet", () => {
    const nothing = resolveMentionTarget({
      id: "2004",
      text: "@SolShieldScan gm",
      expandedUrls: [],
      referencedTweets: [],
    });
    expect(nothing).toBeNull();
  });

  it("ignores social chatter and bot self-thread banter while preserving deliberate audit summons", () => {
    const botId = "2120976003053023232";

    // Casual multi-account shoutout / thread banter
    expect(
      resolveMentionTarget(
        {
          id: "2005",
          text: "@SolShieldScan @AskVenice @DegenCapitalLLC",
          expandedUrls: [],
          referencedTweets: [
            { type: "replied_to", id: "1990", authorId: "999", text: "https://example.xyz" },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Replying to @SolShieldScan's own promo tweet with banter must NOT audit SolShield's own post
    expect(
      resolveMentionTarget(
        {
          id: "2006",
          text: "@SolShieldScan @AskVenice @solana look sir",
          inReplyToUserId: botId,
          expandedUrls: [],
          referencedTweets: [
            {
              type: "replied_to",
              id: "1991",
              authorId: botId,
              text: "Introducing SolShield https://sol-shield.xyz",
              expandedUrls: ["https://sol-shield.xyz"],
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Auto-inherited thread @mentions with non-audit reaction ("scam", "good tek")
    expect(
      resolveMentionTarget(
        {
          id: "2007",
          text: "@Nuev9999 @SolShieldScan @AskVenice scam",
          inReplyToUserId: "777",
          expandedUrls: [],
          referencedTweets: [
            {
              type: "replied_to",
              id: "1992",
              authorId: "777",
              text: "WTF. @SolShieldScan Only $16K MC",
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    expect(
      resolveMentionTarget(
        {
          id: "2008",
          text: "@Nuev9999 @SolShieldScan @AskVenice good tek",
          inReplyToUserId: "777",
          expandedUrls: [],
          referencedTweets: [
            {
              type: "replied_to",
              id: "1992",
              authorId: "777",
              text: "WTF. @SolShieldScan Only $16K MC",
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Quote-tweet reaction without audit intent should NOT auto-resolve quoted attachment URL
    expect(
      resolveMentionTarget(
        {
          id: "2009",
          text: "WTF. @SolShieldScan Only $16K MC and it has not migrated yet.",
          expandedUrls: ["https://x.com/someone/status/1899123456789012333"],
          referencedTweets: [
            { type: "quoted", id: "1899123456789012333", authorId: "888", text: "Launch live!" },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Even bare "@SolShieldScan" replying directly to @SolShieldScan's own tweet is ignored
    expect(
      resolveMentionTarget(
        {
          id: "2010",
          text: "@SolShieldScan",
          inReplyToUserId: botId,
          expandedUrls: [],
          referencedTweets: [{ type: "replied_to", id: "1994", authorId: botId, text: "GM" }],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Explicit scan request replying to another project's tweet SHOULD audit the parent tweet
    expect(
      resolveMentionTarget(
        {
          id: "2011",
          text: "@FounderDev @SolShieldScan pls scan",
          inReplyToUserId: "555",
          expandedUrls: [],
          referencedTweets: [
            {
              type: "replied_to",
              id: "1995",
              authorId: "555",
              text: "Check our new Rust DEX",
              expandedUrls: ["https://github.com/founder/dex"],
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBe("https://github.com/founder/dex");

    // A bare summon with no project evidence in the quoted post is ignored
    expect(
      resolveMentionTarget(
        {
          id: "2012",
          text: "@SolShieldScan",
          expandedUrls: ["https://x.com/someone/status/1899123456789012999"],
          referencedTweets: [
            {
              type: "quoted",
              id: "1899123456789012999",
              authorId: "888",
              text: "Built in 48 hours",
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Explicit Solana CA pasted under @SolShieldScan's own thread STILL triggers audit
    expect(
      resolveMentionTarget(
        {
          id: "2013",
          text: "@SolShieldScan scan CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
          inReplyToUserId: botId,
          expandedUrls: [],
          referencedTweets: [{ type: "replied_to", id: "1994", authorId: botId, text: "Try me" }],
        },
        "SolShieldScan",
        botId
      )
    ).toBe("CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx");
  });

  it("ignores media/photo self-links, SolShield own domains, self-thread banter, and casual URL chatter", () => {
    const botId = "2120976003053023232";
    const founderId = "881776365497753600";

    // Mention with attached image (/photo/1 auto-expanded by X API v2) and NO CA must NOT self-scan
    expect(
      resolveMentionTarget(
        {
          id: "2121764669945962877",
          authorId: founderId,
          text: "Cooking something with BotFather @SolShieldScan https://t.co/uToUTBKTbn",
          expandedUrls: [
            "https://x.com/Rawonbening_/status/2121764669945962877/photo/1",
          ],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Self-reply thread update mentioning @SolShieldScan with screenshot + non-audit prose must NOT scan
    expect(
      resolveMentionTarget(
        {
          id: "2121819083801014723",
          authorId: founderId,
          inReplyToUserId: founderId,
          text: "@SolShieldScan Looks like @SolShieldScan x bot is staying free forever. https://t.co/QNSXi6lfUV",
          expandedUrls: [
            "https://x.com/Rawonbening_/status/2121819083801014723/photo/1",
            "https://pic.x.com/QNSXi6lfUV",
          ],
          referencedTweets: [
            {
              type: "replied_to",
              id: "2121818000000000000",
              authorId: founderId,
              text: "SolShield announcement",
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Self-reply narration mentioning "scan" without a target must NOT scan own parent tweet
    expect(
      resolveMentionTarget(
        {
          id: "2121819511221526769",
          authorId: founderId,
          inReplyToUserId: founderId,
          text: "@SolShieldScan scan cost is $0.16 per audit now",
          expandedUrls: [],
          referencedTweets: [
            {
              type: "replied_to",
              id: "2121818000000000000",
              authorId: founderId,
              text: "SolShield announcement",
            },
          ],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Sharing SolShield's own URL alongside @SolShieldScan must NOT audit sol-shield.xyz
    expect(
      resolveMentionTarget(
        {
          id: "2121900000000000001",
          authorId: founderId,
          text: "Try @SolShieldScan check https://sol-shield.xyz/buildcheck today!",
          expandedUrls: ["https://sol-shield.xyz/buildcheck"],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Casual discussion or partner shoutout linking an external website/X post without audit intent must NOT scan
    expect(
      resolveMentionTarget(
        {
          id: "2121900000000000002",
          authorId: founderId,
          text: "@AskVenice @SolShieldScan https://builtonvenice.ai",
          expandedUrls: ["https://builtonvenice.ai"],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    expect(
      resolveMentionTarget(
        {
          id: "2121900000000000003",
          authorId: founderId,
          text: "Proud to ship with @SolShieldScan and read https://x.com/AskVenice/status/1900000000000000001",
          expandedUrls: ["https://x.com/AskVenice/status/1900000000000000001"],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBeNull();

    // Casual sentence WITH an explicit Solana CA STILL triggers CA audit
    expect(
      resolveMentionTarget(
        {
          id: "2121900000000000004",
          authorId: founderId,
          text: "Please scan CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx @SolShieldScan?",
          expandedUrls: ["https://x.com/Rawonbening_/status/2121900000000000004/photo/1"],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBe("CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx");

    // Clean command "@SolShieldScan <url>" or explicit audit keyword + URL STILL triggers audit
    expect(
      resolveMentionTarget(
        {
          id: "2121900000000000005",
          text: "@SolShieldScan scan https://github.com/founder/real-protocol",
          expandedUrls: ["https://github.com/founder/real-protocol"],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBe("https://github.com/founder/real-protocol");

    expect(
      resolveMentionTarget(
        {
          id: "2121900000000000006",
          text: "@SolShieldScan audit https://real-protocol.example",
          expandedUrls: ["https://real-protocol.example"],
          referencedTweets: [],
        },
        "SolShieldScan",
        botId
      )
    ).toBe("https://real-protocol.example");
  });

  it("strips self-photo/video links in fetchBotMentions, masks raw CAs in reply text, and classifies permanent X rejections", async () => {
    const mentions = await fetchBotMentions(TEST_OAUTH_CONFIG, "2120976003053023232", undefined, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: "9010",
                text: "Cooking @SolShieldScan https://t.co/abc",
                author_id: "881776365497753600",
                entities: {
                  urls: [
                    { expanded_url: "https://x.com/Rawonbening_/status/9010/photo/1" },
                    { expanded_url: "https://pic.x.com/abc" },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    });
    expect(mentions).toHaveLength(1);
    expect(mentions[0].expandedUrls).toEqual([]);
    expect(resolveMentionTarget(mentions[0], "SolShieldScan", "2120976003053023232")).toBeNull();

    expect(
      maskCryptoAddresses(
        "Mint 7TdyYXZFQ5d3QUCi9pGWMdZMhJSoedQMejVaLUsTwxf9 and 0x1234567890abcdef1234567890abcdef12345678 lack locks"
      )
    ).toBe("Mint 7TdyYX...wxf9 and 0x1234...5678 lack locks");

    expect(new XApiError("forbidden", 403).isPermanentRejection).toBe(true);
    expect(new XApiError("bad request", 400).isPermanentRejection).toBe(true);
    expect(new XApiError("not found", 404).isPermanentRejection).toBe(true);
    expect(new XApiError("credits", 402).isPermanentRejection).toBe(false);
    expect(new XApiError("rate limit", 429).isPermanentRejection).toBe(false);
    expect(new XApiError("unavailable", 503).isPermanentRejection).toBe(false);
  });

  it("formats concise X replies within 280 characters with score and buildcheck link", () => {
    const det = buildDeterministicBuildCheck({
      id: "bc_tweet_1",
      createdAt: new Date().toISOString(),
      elapsedMs: 3100,
      target: {
        rawInput: "https://github.com/Blanksite/solshield",
        kind: "github_repo",
        githubOwnerRepo: "Blanksite/solshield",
        normalizedUrl: "https://github.com/Blanksite/solshield",
        hostname: "github.com",
      },
      browser: {
        mode: "local-chromium",
        executableLabel: "Chromium",
        stops: [],
        discoveredGithubRepos: [],
        discoveredXUrls: [],
        discoveredSolanaAddresses: [],
        discoveredWebsiteUrls: [],
        totalXhrObserved: 0,
        notes: [],
      },
      github: {
        queried: true,
        exists: true,
        fullName: "Blanksite/solshield",
        url: "https://github.com/Blanksite/solshield",
        description: null,
        stars: 20,
        forks: 2,
        openIssues: 0,
        isFork: false,
        forkParent: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: new Date().toISOString(),
        ageDays: 90,
        ownerAccountAgeDays: 365,
        recentCommitCount: 25,
        uniqueAuthorCount: 2,
        burstCommitRatio: 0.2,
        topLanguages: ["TypeScript"],
        topLevelFiles: ["package.json", "tests"],
        hasTestsOrCi: true,
        hasPackageManifest: true,
        signals: [
          {
            code: "ACTIVE_TESTS",
            severity: "INFO",
            message: "Repository contains automated test suites and CI configuration with consistent multi-month commit history.",
          },
        ],
      },
      chain: null,
      domain: null,
      xPost: null,
    });

    const tweet = formatBuildCheckReplyTweet(
      {
        ...det,
        inferenceMode: "deterministic-fallback",
        modelsUsed: ["deterministic-forensic-v1"],
        visionSummary: null,
        privacyAttestation: "Zero Data Retention",
      },
      "https://sol-shield.xyz"
    );

    expect(tweet.length).toBeLessThanOrEqual(280);
    expect(tweet).toContain("[VERIFIED BUILD]");
    expect(tweet).toContain("Blanksite/solshield");
    expect(tweet).toContain("https://sol-shield.xyz/buildcheck");
  });

  it("signs valid OAuth 1.0a Authorization headers", () => {
    const header = signOAuth1Header({
      method: "POST",
      url: "https://api.x.com/2/tweets",
      apiKey: "ck_test",
      apiSecret: "cs_test",
      accessToken: "tk_test",
      accessSecret: "ts_test",
      timestampSec: "1700000000",
      nonce: "nonce123",
    });

    expect(header.startsWith("OAuth ")).toBe(true);
    expect(header).toContain('oauth_consumer_key="ck_test"');
    expect(header).toContain('oauth_token="tk_test"');
    expect(header).toContain('oauth_signature_method="HMAC-SHA1"');
    expect(header).toContain('oauth_signature="');
  });

  it("escapes attacker HTML/JS strings when generating Evidence Card HTML", () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"
    );

    const det = buildDeterministicBuildCheck({
      id: "bc_xss_1",
      createdAt: new Date().toISOString(),
      elapsedMs: 1200,
      target: {
        rawInput: "https://evil.example",
        kind: "website",
        normalizedUrl: "https://evil.example",
        hostname: "evil.example",
      },
      browser: {
        mode: "local-chromium",
        executableLabel: "Chromium",
        stops: [],
        discoveredGithubRepos: [],
        discoveredXUrls: [],
        discoveredSolanaAddresses: [],
        discoveredWebsiteUrls: [],
        totalXhrObserved: 0,
        notes: [],
      },
      github: null,
      chain: null,
      domain: null,
      xPost: null,
    });

    const html = buildEvidenceCardHtml({
      ...det,
      headline: '<img src=x onerror=alert(1)> Scam',
      inferenceMode: "deterministic-fallback",
      modelsUsed: ["deterministic-forensic-v1"],
      visionSummary: null,
      privacyAttestation: "Zero retention",
    });

    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("renders a complete PNG when Chromium is unavailable", async () => {
    const report = buildDeterministicBuildCheck({
      id: "bc_demo_card", createdAt: "2026-11-23T00:00:00Z", elapsedMs: 0,
      target: { rawInput: "example.org", kind: "website", hostname: "example.org" },
      browser: {
        mode: "http-fallback", executableLabel: "HTTP", stops: [], discoveredGithubRepos: [],
        discoveredXUrls: [], discoveredSolanaAddresses: [], discoveredWebsiteUrls: [],
        totalXhrObserved: 0, notes: [],
      },
      github: null, chain: null, domain: null, xPost: null,
    });
    const completeReport: BuildCheckReport = {
      ...report, inferenceMode: "deterministic-fallback", modelsUsed: [],
      visionSummary: null, privacyAttestation: "Public evidence",
    };
    const reply = prepareXReportReply(completeReport, TEST_OAUTH_CONFIG, "card-link");
    expect(reply.shortText).toContain("Not enough evidence to score the build");
    expect(reply.shortText).not.toContain(report.authenticityScore + "/100");
    expect(reply.shortText).toContain("No browser evidence was available");
    expect(reply.shortText).toContain("Website only");
    expect(reply.shortText.endsWith("https://sol-shield.xyz/buildcheck?report=bc_demo_card")).toBe(true);
    expect(reply.shortText.replace(/https?:\/\/\S+/g, "x".repeat(23)).length).toBeLessThanOrEqual(280);
    expect(reply.longText).toContain("Evidence coverage:");
    expect(reply.longText).toContain("Website only");
    expect(reply.longText?.endsWith("https://sol-shield.xyz/buildcheck?report=bc_demo_card")).toBe(true);
    expect(() => prepareXReportReply({ ...completeReport, id: "" }, TEST_OAUTH_CONFIG, "card-link"))
      .toThrow(/valid report ID/);
    const png = await renderXCardPng(completeReport);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(675);
    expect(png.subarray(-8, -4).toString()).toBe("IEND");
    // Both evidence panels must survive on workers without a browser.
    const { default: sharp } = await import("sharp");
    const pixelAt = (left: number) => sharp(png).removeAlpha().extract({ left, top: 350, width: 1, height: 1 }).raw().toBuffer();
    const [matrixPanel, gap, findingsPanel] = await Promise.all([pixelAt(49), pixelAt(487), pixelAt(505)]);
    expect(matrixPanel).toEqual(findingsPanel);
    expect(matrixPanel).not.toEqual(gap);
  });

  it("requires the migrated account cursor before starting a production poll", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "solshield-cursor-"));
    const file = path.join(dir, "state.json");
    try {
      const resume = () => loadBotState(file, true);
      expect(resume).toThrow(/Cannot resume/);
      fs.writeFileSync(file, "{");
      expect(resume).toThrow(/Cannot resume/);
      const state = loadBotState(file);
      state.botUserId = "42";
      recordProcessedMention(state, "1010", "user_42", 1_000_000);
      saveBotState(file, state);
      expect(resume()).toEqual(state);
      fs.writeFileSync(file, JSON.stringify({ ...state, processedTweetIds: null }));
      expect(resume).toThrow(/Cannot resume/);
      fs.writeFileSync(file, JSON.stringify({ ...state, lastMentionId: "invalid" }));
      expect(resume).toThrow(/Cannot resume/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("persists processed tweet IDs and enforces author rate limits cleanly", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "solshield-bot-"));
    const stateFile = path.join(tmpDir, "state.json");

    try {
      const state = loadBotState(stateFile);
      expect(state.processedTweetIds).toEqual([]);

      recordProcessedMention(state, "1005", "user_42", 1_000_000);
      saveBotState(stateFile, state);

      const reloaded = loadBotState(stateFile);
      expect(isTweetProcessed(reloaded, "1005")).toBe(true);
      expect(reloaded.lastMentionId).toBe("1005");
      expect(isAuthorRateLimited(reloaded, "user_42", 90_000, 1_030_000)).toBe(true);
      expect(isAuthorRateLimited(reloaded, "user_42", 90_000, 1_120_000)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("supports @SolShieldScan handle resolution and URL-free low-cost X reply mode", () => {
    const target = resolveMentionTarget(
      {
        id: "3001",
        text: "@SolShieldScan check https://x.com/SolShieldScan vs https://github.com/Blanksite/solshield",
        expandedUrls: [
          "https://x.com/SolShieldScan",
          "https://github.com/Blanksite/solshield",
        ],
        referencedTweets: [],
      },
      "SolShieldScan"
    );
    expect(target).toBe("https://github.com/Blanksite/solshield");

    const det = buildDeterministicBuildCheck({
      id: "bc_nolink_1",
      createdAt: new Date().toISOString(),
      elapsedMs: 1400,
      target: {
        rawInput: "https://github.com/Blanksite/solshield",
        kind: "github_repo",
        githubOwnerRepo: "Blanksite/solshield",
        normalizedUrl: "https://github.com/Blanksite/solshield",
        hostname: "github.com",
      },
      browser: {
        mode: "local-chromium",
        executableLabel: "Chromium",
        stops: [],
        discoveredGithubRepos: [],
        discoveredXUrls: [],
        discoveredSolanaAddresses: [],
        discoveredWebsiteUrls: [],
        totalXhrObserved: 0,
        notes: [],
      },
      github: null,
      chain: null,
      domain: null,
      xPost: null,
    });

    const lowCostTweet = formatBuildCheckReplyTweet(
      {
        ...det,
        inferenceMode: "venice-live-api",
        modelsUsed: ["llama-3.3-70b"],
        visionSummary: null,
        privacyAttestation: "Zero Data Retention",
      },
      "https://sol-shield.xyz",
      { includeUrl: false }
    );
    expect(lowCostTweet.length).toBeLessThanOrEqual(280);
    expect(lowCostTweet).not.toContain("https://");
    expect(lowCostTweet).toContain("SolShield x Venice AI");

    const html = buildEvidenceCardHtml(
      {
        ...det,
        inferenceMode: "venice-live-api",
        modelsUsed: ["qwen3-vl-235b-a22b", "llama-3.3-70b"],
        visionSummary: null,
        privacyAttestation: "Zero Data Retention",
      },
      { botHandle: "SolShieldScan" }
    );
    expect(html).toContain("@SolShieldScan");
    expect(html).toContain("VENICE AI");
  });

  it("blocks self-mentions, stale historical mentions, cooldown spam, and daily cap overruns", () => {
    const nowMs = Date.parse("2026-11-14T12:00:00.000Z");
    const state = loadBotState(path.join(os.tmpdir(), "nonexistent-solshield-state.json"));
    state.botUserId = "bot_999";

    const selfDecision = evaluateMentionGuard({
      mentionId: "4001",
      authorId: "bot_999",
      createdAt: "2026-11-14T11:59:00.000Z",
      state,
      maxMentionAgeMinutes: 30,
      authorCooldownMs: 90_000,
      maxRepliesPerDay: 5,
      nowMs,
    });
    expect(selfDecision).toEqual({
      allow: false,
      reason: "self_mention",
      recordProcessed: true,
    });

    const staleDecision = evaluateMentionGuard({
      mentionId: "4002",
      authorId: "user_1",
      createdAt: "2026-11-14T10:00:00.000Z",
      state,
      maxMentionAgeMinutes: 30,
      authorCooldownMs: 90_000,
      maxRepliesPerDay: 5,
      nowMs,
    });
    expect(staleDecision).toEqual({
      allow: false,
      reason: "stale_mention",
      recordProcessed: true,
    });

    const validDecision = evaluateMentionGuard({
      mentionId: "4003",
      authorId: "user_2",
      createdAt: "2026-11-14T11:55:00.000Z",
      state,
      maxMentionAgeMinutes: 30,
      authorCooldownMs: 90_000,
      maxRepliesPerDay: 2,
      nowMs,
    });
    expect(validDecision).toEqual({ allow: true });

    recordReplySent(state, nowMs);
    recordReplySent(state, nowMs + 1000);
    expect(getRepliesTodayCount(state, nowMs + 2000)).toBe(2);
    expect(canSendDailyReply(state, 2, nowMs + 2000)).toBe(false);

    const cappedDecision = evaluateMentionGuard({
      mentionId: "4004",
      authorId: "user_3",
      createdAt: "2026-11-14T11:59:30.000Z",
      state,
      maxMentionAgeMinutes: 30,
      authorCooldownMs: 90_000,
      maxRepliesPerDay: 2,
      nowMs: nowMs + 2000,
    });
    expect(cappedDecision).toEqual({
      allow: false,
      reason: "daily_limit_reached",
      recordProcessed: true,
    });

    // Rolls over automatically on the next UTC day
    const nextDayMs = Date.parse("2026-11-15T00:05:00.000Z");
    expect(getRepliesTodayCount(state, nextDayMs)).toBe(0);
    expect(canSendDailyReply(state, 2, nextDayMs)).toBe(true);
  });

  it("uploads PNG evidence via X API v2 /2/media/upload and falls back to v2 chunked upload", async () => {
    const seenUrls: string[] = [];
    const oneShotFetch: typeof fetch = async (input) => {
      seenUrls.push(String(input));
      return new Response(JSON.stringify({ data: { id: "9988776655" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const mediaId = await uploadEvidencePngToX(
      TEST_OAUTH_CONFIG,
      Buffer.from("png-bytes"),
      { fetchImpl: oneShotFetch }
    );
    expect(mediaId).toBe("9988776655");
    expect(seenUrls[0]).toBe("https://api.x.com/2/media/upload");

    const chunkedUrls: string[] = [];
    const chunkedFallbackFetch: typeof fetch = async (input) => {
      const url = String(input);
      chunkedUrls.push(url);
      if (url === "https://api.x.com/2/media/upload") {
        return new Response("unsupported multipart", { status: 415 });
      }
      if (url === "https://api.x.com/2/media/upload/initialize") {
        return new Response(JSON.stringify({ data: { id: "77665544" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "https://api.x.com/2/media/upload/77665544/append") {
        return new Response(null, { status: 204 });
      }
      if (url === "https://api.x.com/2/media/upload/77665544/finalize") {
        return new Response(JSON.stringify({ data: { id: "77665544" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("unexpected", { status: 500 });
    };

    const chunkedId = await uploadEvidencePngToX(
      TEST_OAUTH_CONFIG,
      Buffer.from("png-bytes-chunked"),
      { fetchImpl: chunkedFallbackFetch }
    );
    expect(chunkedId).toBe("77665544");
    expect(chunkedUrls).toEqual([
      "https://api.x.com/2/media/upload",
      "https://api.x.com/2/media/upload/initialize",
      "https://api.x.com/2/media/upload/77665544/append",
      "https://api.x.com/2/media/upload/77665544/finalize",
    ]);
  });

  it("retries transient HTTP 429 rate limits with Retry-After and flags HTTP 402 credit exhaustion", async () => {
    const sleeps: number[] = [];
    let attempt = 0;
    const retry429Fetch: typeof fetch = async () => {
      attempt += 1;
      if (attempt === 1) {
        return new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "2" },
        });
      }
      return new Response(JSON.stringify({ data: [{ id: "5001", text: "@SolShieldScan check" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const mentions = await fetchBotMentions(TEST_OAUTH_CONFIG, "bot_1", null, {
      fetchImpl: retry429Fetch,
      sleepImpl: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(attempt).toBe(2);
    expect(sleeps).toEqual([2000]);
    expect(mentions).toHaveLength(1);

    const creditExhaustedFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ title: "CreditsDepleted" }), { status: 402 });

    await expect(
      postReplyTweetOnX(
        TEST_OAUTH_CONFIG,
        { text: "hello", replyToTweetId: "5001" },
        { fetchImpl: creditExhaustedFetch }
      )
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof XApiError &&
        err.isCreditsExhausted === true &&
        err.status === 402
    );
  });

  it("prefers zero-cost OAuth /2/users/me lookup when matching botHandle and verifies the credential owner", async () => {
    const meCalls: string[] = [];
    const uid = await fetchBotUserId(TEST_OAUTH_CONFIG, {
      fetchImpl: async (input) => {
        meCalls.push(String(input));
        return new Response(
          JSON.stringify({ data: { id: "2120976003053023232", username: "SolShieldScan" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });
    expect(uid).toBe("2120976003053023232");
    expect(meCalls).toEqual(["https://api.x.com/2/users/me"]);
  });

  it("resolves a native quote's CA with X's attachment URL and skips an unrelated profile link", async () => {
    const mint = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
    const quoted = { id: "9501", author_id: "founder", text: "Token CA " + mint };
    const attachment = { url: "https://t.co/quoted", expanded_url: "https://x.com/project/status/9501" };
    const base = { id: "9502", author_id: "reader", text: "@SolShieldScan scan https://t.co/quoted",
      referenced_tweets: [{ type: "quoted", id: quoted.id }], entities: { urls: [attachment] } };
    const mentions = await fetchBotMentions(TEST_OAUTH_CONFIG, "bot", undefined, {
      fetchImpl: async () => Response.json({
        data: [base, { ...base, id: "9503", text: "@SolShieldScan scan https://x.com/person https://t.co/quoted" }],
        includes: { tweets: [quoted] },
      }),
    });
    expect(resolveMentionTarget(mentions.find(m => m.id === "9502")!, "SolShieldScan", "bot")).toBe(mint);
    expect(resolveMentionTarget(mentions.find(m => m.id === "9503")!, "SolShieldScan", "bot")).toBeNull();
  });

  it("maps inReplyToUserId and referencedTweets authorId from fetchBotMentions", async () => {
    let requestedUrl = "";
    const mentions = await fetchBotMentions(TEST_OAUTH_CONFIG, "2120976003053023232", undefined, {
      fetchImpl: async (input) => {
        requestedUrl = String(input);
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "9001",
                text: "@SolShieldScan look sir",
                author_id: "333",
                in_reply_to_user_id: "2120976003053023232",
                referenced_tweets: [{ type: "replied_to", id: "8001" }],
              },
            ],
            includes: {
              tweets: [
                {
                  id: "8001",
                  author_id: "2120976003053023232",
                  text: "SolShield announcement https://sol-shield.xyz",
                },
              ],
              users: [{ id: "333", username: "Encrypt186" }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    const parsed = new URL(requestedUrl);
    expect(parsed.searchParams.get("tweet.fields")).toContain("in_reply_to_user_id");
    expect(parsed.searchParams.get("tweet.fields")).toContain("author_id");
    expect(mentions).toHaveLength(1);
    expect(mentions[0].inReplyToUserId).toBe("2120976003053023232");
    expect(mentions[0].referencedTweets[0].authorId).toBe("2120976003053023232");
    expect(
      resolveMentionTarget(mentions[0], "SolShieldScan", "2120976003053023232")
    ).toBeNull();
  });

  it("includes token name and ticker symbol on both X reply tweets and Evidence Cards", () => {
    const det = buildDeterministicBuildCheck({
      id: "bc_token_meta_1",
      createdAt: new Date().toISOString(),
      elapsedMs: 1800,
      target: {
        rawInput: "F3K9mo611vPLWM19QztPU94w23tU5m6D3hw9h41YYbM2",
        kind: "token_ca",
        mintAddress: "F3K9mo611vPLWM19QztPU94w23tU5m6D3hw9h41YYbM2",
      },
      browser: {
        mode: "local-chromium",
        executableLabel: "Chromium",
        stops: [],
        discoveredGithubRepos: [],
        discoveredXUrls: [],
        discoveredSolanaAddresses: [],
        discoveredWebsiteUrls: [],
        totalXhrObserved: 0,
        notes: [],
      },
      github: null,
      chain: {
        mintAddress: "F3K9mo611vPLWM19QztPU94w23tU5m6D3hw9h41YYbM2",
        tokenReport: {
          mintAddress: "F3K9mo611vPLWM19QztPU94w23tU5m6D3hw9h41YYbM2",
          tokenProgram: "SPL Token",
          programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          isToken2022: false,
          isPumpFunSuffix: false,
          name: "GTA INU",
          symbol: "GI",
          decimals: 6,
          rawSupply: "1000000000000000",
          supplyUi: 1000000000,
          mintAuthority: null,
          freezeAuthority: null,
          extensions: [],
          transferFeeBps: null,
          permanentDelegate: null,
          transferHookProgramId: null,
          defaultAccountState: null,
          topHolders: [],
          top5Pct: 14.5,
          top10Pct: 21.0,
          riskScore: 10,
          classification: "SAFE",
          recommendedAction: "VERIFIED_SAFE",
          executiveSummary: "Authorities revoked.",
          flags: [],
          slot: 1,
          latencyMs: 120,
          inferenceMode: "deterministic-fallback",
          privacyAttestation: "Zero Data Retention",
        },
        dexPair: null,
        accountRecentTxCount: 10,
      },
      domain: null,
      xPost: null,
    });

    const report = {
      ...det,
      inferenceMode: "venice-live-api" as const,
      modelsUsed: ["llama-3.3-70b"],
      visionSummary: null,
      privacyAttestation: "Zero Data Retention",
    };

    const tweet = formatBuildCheckReplyTweet(report, "https://sol-shield.xyz");
    expect(tweet.length).toBeLessThanOrEqual(280);
    expect(tweet).toContain("GTA INU ($GI)");
    expect(tweet).toContain("F3K9mo...YbM2");

    const caption = prepareXReportReply(report, TEST_OAUTH_CONFIG, "card-link").shortText;
    expect(caption).toMatch(/^\$GI · Not enough evidence to score the build/);
    expect(caption).toContain("Mint and freeze authorities are revoked.");
    expect(caption.endsWith("/buildcheck?report=bc_token_meta_1")).toBe(true);
    expect(caption.match(/https?:\/\//g)).toHaveLength(1);
    expect(caption.replace(/https?:\/\/\S+/g, "x".repeat(23)).length).toBeLessThanOrEqual(280);

    const html = buildEvidenceCardHtml(report, { botHandle: "SolShieldScan" });
    expect(html).toContain("GTA INU ($GI)");
    expect(html).toContain("F3K9mo611vPLWM19QztPU94w23tU5m6D3hw9h41YYbM2");
    expect(html).toContain("GREEN FLAGS");
    expect(html).toContain("RED FLAGS &amp; GAPS");
    expect(html).toContain("token-avatar-fallback\">GI</div>");
  });

  it("renders tokenLogoDataUri, sanitizes unsafe URIs, and escapes green/red flags on Evidence Card", () => {
    const det = buildDeterministicBuildCheck({
      id: "bc_token_meta_2",
      createdAt: new Date().toISOString(),
      elapsedMs: 1200,
      target: {
        rawInput: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
        kind: "token_ca",
        mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
      },
      browser: {
        mode: "local-chromium",
        executableLabel: "Chromium",
        stops: [],
        discoveredGithubRepos: [],
        discoveredXUrls: [],
        discoveredSolanaAddresses: [],
        discoveredWebsiteUrls: [],
        totalXhrObserved: 0,
        notes: [],
      },
      github: null,
      chain: {
        mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
        tokenReport: {
          mintAddress: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
          tokenProgram: "SPL Token",
          programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          isToken2022: false,
          isPumpFunSuffix: false,
          name: "TestShield",
          symbol: "SHLD",
          decimals: 6,
          rawSupply: "1000000000000000",
          supplyUi: 1000000000,
          mintAuthority: null,
          freezeAuthority: null,
          extensions: [],
          transferFeeBps: null,
          permanentDelegate: null,
          transferHookProgramId: null,
          defaultAccountState: null,
          topHolders: [],
          top5Pct: 12,
          top10Pct: 19,
          riskScore: 15,
          classification: "SAFE",
          recommendedAction: "VERIFIED_SAFE",
          executiveSummary: "Authorities revoked.",
          flags: [],
          slot: 1,
          latencyMs: 90,
          inferenceMode: "deterministic-fallback",
          privacyAttestation: "Zero Data Retention",
        },
        dexPair: null,
        accountRecentTxCount: 5,
      },
      domain: null,
      xPost: null,
    });

    const report = {
      ...det,
      inferenceMode: "venice-live-api" as const,
      modelsUsed: ["llama-3.3-70b"],
      visionSummary: null,
      privacyAttestation: "Zero Data Retention",
      verifiedSignals: [
        "Mint & freeze authorities revoked",
        "Liquidity locked > 12 months <script>alert(1)</script>",
      ],
      keyRedFlags: [
        "Dev wallet still holds 8% supply",
        "Unverified marketing claim \"soon\"",
      ],
    };

    const validPngUri = "data:image/png;base64,iVBORw0KGgo=";
    const htmlWithLogo = buildEvidenceCardHtml(report, {
      botHandle: "SolShieldScan",
      tokenLogoDataUri: validPngUri,
    });
    expect(htmlWithLogo).toContain(`class="token-avatar-img" src="${validPngUri}"`);
    expect(htmlWithLogo).toContain("Mint &amp; freeze authorities revoked");
    expect(htmlWithLogo).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(htmlWithLogo).not.toContain("<script>alert(1)");
    expect(htmlWithLogo).toContain("Dev wallet still holds 8% supply");
    expect(htmlWithLogo).toContain("Unverified marketing claim &quot;soon&quot;");

    const svgUri = "data:image/svg+xml;base64,PHN2Zz4=";
    const htmlRejectedSvg = buildEvidenceCardHtml(report, {
      botHandle: "SolShieldScan",
      tokenLogoDataUri: svgUri,
    });
    expect(htmlRejectedSvg).not.toContain("image/svg+xml");
    expect(htmlRejectedSvg).toContain("token-avatar-fallback\">SH</div>");

    const htmlEmptyFlags = buildEvidenceCardHtml(
      { ...report, verifiedSignals: [], keyRedFlags: [] },
      { botHandle: "SolShieldScan" }
    );
    expect(htmlEmptyFlags).toContain("No strong green flags recorded yet");
    expect(htmlEmptyFlags).toContain("No critical red flags detected");
  });

  it("loadTokenLogoDataUri blocks loopback/metadata URLs, rejects SVGs, and encodes safe raster PNGs", async () => {
    expect(await loadTokenLogoDataUri(null)).toBeNull();
    expect(await loadTokenLogoDataUri("http://127.0.0.1/logo.png")).toBeNull();
    expect(await loadTokenLogoDataUri("http://169.254.169.254/latest/meta-data")).toBeNull();

    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<svg></svg>", {
          status: 200,
          headers: { "content-type": "image/svg+xml" },
        })
      )
      .mockResolvedValueOnce(
        new Response(pngHeader, {
          status: 200,
          headers: { "content-type": "image/png" },
        })
      );

    expect(await loadTokenLogoDataUri("https://1.1.1.1/bad.svg", fetchMock)).toBeNull();
    const validDataUri = await loadTokenLogoDataUri("https://1.1.1.1/good.png", fetchMock);
    expect(validDataUri).toBe(`data:image/png;base64,${Buffer.from(pngHeader).toString("base64")}`);
  });

  it("uses targets in the full Note Tweet before consulting profile context", async () => {
    let capturedUrl = "";
    const mentions = await fetchBotMentions(TEST_OAUTH_CONFIG, "2120976003053023232", undefined, {
      fetchImpl: async (url) => {
        capturedUrl = typeof url === "string" ? url : url.toString();
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "2123037884320252322",
                text: "@Use_Archivum @SolShieldScan scan",
                author_id: "7001",
                in_reply_to_user_id: "8001",
                referenced_tweets: [
                  { type: "replied_to", id: "2123032889386496247" },
                ],
              },
            ],
            includes: {
              tweets: [
                {
                  id: "2123032889386496247",
                  text: "Most AI agents forget everything... https://t.co/video1",
                  author_id: "8001",
                  note_tweet: {
                    text: "Get started:\n`npx archivums init`\nOr try the simulation:\ntryarchivum.com/try",
                    entities: {
                      urls: [
                        { expanded_url: "https://tryarchivum.com/try" },
                      ],
                    },
                  },
                },
              ],
              users: [
                { id: "7001", username: "0xychllink" },
                {
                  id: "8001",
                  username: "Use_Archivum",
                  name: "Archivum",
                  description:
                    "Give your AI agent a memory it keeps. 0xda4283f14b487034b90d865aac489994f2c680c4",
                  entities: {
                    url: {
                      urls: [{ expanded_url: "https://tryarchivum.com" }],
                    },
                  },
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    expect(capturedUrl).toContain("note_tweet");
    expect(capturedUrl).toContain("referenced_tweets.id.author_id");
    expect(mentions).toHaveLength(1);
    expect(mentions[0].referencedTweets[0].authorUsername).toBe("Use_Archivum");
    expect(mentions[0].referencedTweets[0].authorBio).toBeUndefined();

    const resolved = resolveMentionTarget(mentions[0], "SolShieldScan", "2120976003053023232");
    expect(resolved).toBe("https://tryarchivum.com/try");

    const scan = resolveMentionScan(mentions[0], "SolShieldScan", "2120976003053023232");
    expect(scan?.extraText).toContain("npx archivums init");
    expect(scan?.extraText).not.toContain("0xda4283f14b487034b90d865aac489994f2c680c4");

    const bioOnlyTarget = resolveMentionTarget(
      {
        id: "99001",
        authorId: "7001",
        inReplyToUserId: "8001",
        text: "@Use_Archivum @SolShieldScan scan",
        expandedUrls: [],
        referencedTweets: [
          {
            type: "replied_to",
            id: "99000",
            authorId: "8001",
            authorUsername: "Use_Archivum",
            text: "Look at this demo video",
            expandedUrls: [],
            authorBio: "0xda4283f14b487034b90d865aac489994f2c680c4",
            authorUrls: ["https://tryarchivum.com"],
          },
        ],
      },
      "SolShieldScan",
      "2120976003053023232"
    );
    expect(bioOnlyTarget).toBeNull();
  });

  it("fetches recent replied mention IDs from bot timeline to block duplicate replies across workers", async () => {
    const replied = await fetchBotRecentRepliedMentionIds(
      TEST_OAUTH_CONFIG,
      "2120976003053023232",
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              data: [
                {
                  id: "2123038175140733042",
                  referenced_tweets: [
                    { type: "replied_to", id: "2123037884320252322" },
                  ],
                },
                {
                  id: "2123000000000000001",
                  referenced_tweets: [{ type: "quoted", id: "111" }],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          ),
      }
    );
    expect(replied.has("2123037884320252322")).toBe(true);
    expect(replied.has("111")).toBe(false);

    // Fails open to empty set on transient network failure
    await expect(fetchBotRecentRepliedMentionIds(
      TEST_OAUTH_CONFIG,
      "2120976003053023232",
      {
        fetchImpl: async () => new Response("rate limit", { status: 429 }),
        maxRateLimitRetries: 0,
      }
    )).rejects.toMatchObject({ status: 429 });
  });

  it("resolves parent CA when X auto-prepends multiple @mentions in a reply header (e.g. @Use_Archivum @ponsdotfamily @SolShieldScan)", () => {
    const resolved = resolveMentionTarget(
      {
        id: "2123064441440985566",
        authorId: "881776365497753600",
        inReplyToUserId: "2122666902484815872",
        text: "@Use_Archivum @ponsdotfamily @SolShieldScan scan",
        expandedUrls: [],
        referencedTweets: [
          {
            type: "replied_to",
            id: "2123025500930990562",
            authorId: "2122666902484815872",
            authorUsername: "Use_Archivum",
            text: "Archivum officially live on @ponsdotfamily.\n\nCA: 0xda4283f14b487034b90d865aac489994f2c680c4",
            expandedUrls: ["https://tryarchivum.com"],
          },
        ],
      },
      "SolShieldScan",
      "2120976003053023232"
    );
    expect(resolved).toBe("0xda4283f14b487034b90d865aac489994f2c680c4");

    // Still ignores multi-handle replies with casual chatter (no audit intent)
    expect(
      resolveMentionTarget(
        {
          id: "2123064441440985999",
          authorId: "881776365497753600",
          inReplyToUserId: "2122666902484815872",
          text: "@Use_Archivum @ponsdotfamily @SolShieldScan congrats on launch!",
          expandedUrls: [],
          referencedTweets: [
            {
              type: "replied_to",
              id: "2123025500930990562",
              authorId: "2122666902484815872",
              text: "CA: 0xda4283f14b487034b90d865aac489994f2c680c4",
            },
          ],
        },
        "SolShieldScan",
        "2120976003053023232"
      )
    ).toBeNull();
  });

  it("keeps profiles out of the synchronous post-only resolver", async () => {
    const mentions = await fetchBotMentions(TEST_OAUTH_CONFIG, "2120976003053023232", undefined, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: "2123068197264089467",
                text: "@Use_Archivum @SolShieldScan scan",
                author_id: "881776365497753600",
                in_reply_to_user_id: "2122666902484815872",
                referenced_tweets: [{ type: "replied_to", id: "2123058483146924153" }],
              },
            ],
            includes: {
              tweets: [
                {
                  id: "2123058483146924153",
                  text: "Notes are searchable right away. Dreams turn notes into a wiki. https://t.co/TaxciaooWx",
                  author_id: "2122666902484815872",
                  entities: {
                    urls: [
                      {
                        expanded_url:
                          "https://twitter.com/Concept_felipe/status/2123053087975690641",
                      },
                    ],
                  },
                },
              ],
              users: [
                { id: "881776365497753600", username: "Rawonbening_" },
                {
                  id: "2122666902484815872",
                  username: "Use_Archivum",
                  name: "Archivum",
                  profile_image_url:
                    "https://pbs.twimg.com/profile_images/2123008235666075649/lcNeVkPU_normal.jpg",
                  description:
                    "Give your AI agent a memory it keeps. 0xda4283f14b487034b90d865aac489994f2c680c4",
                  entities: {
                    url: { urls: [{ expanded_url: "https://tryarchivum.com" }] },
                  },
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    });

    expect(mentions).toHaveLength(1);
    const resolved = resolveMentionTarget(mentions[0], "SolShieldScan", "2120976003053023232");
    expect(resolved).toBeNull();

  });
});
