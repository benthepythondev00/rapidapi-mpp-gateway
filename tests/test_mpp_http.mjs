import assert from "node:assert/strict";
import test from "node:test";

import { createGatewayServer } from "../src/http_server.mjs";
import {
  b64urlDecodeJson,
  createTestCredential,
  encodeAuthorizationHeader,
  parseWwwAuthenticate,
} from "../src/mpp.mjs";
import { callRapidApiEndpoint } from "../src/rapidapi.mjs";

const SECRET = "test-rapidapi-mpp-secret-2026";
const REALM = "test.rapidapi-mpp.local";

async function withServer(options, fn) {
  const server = createGatewayServer({
    secretKey: SECRET,
    realm: REALM,
    allowTestProofs: true,
    executeApi: async (apiEntry, input, opts) => ({
      api: apiEntry.name,
      slug: apiEntry.slug,
      apiHost: apiEntry.apiHost,
      hubUrl: apiEntry.hubUrl,
      itemCount: 2,
      callsIncluded: opts.callsIncluded,
      items: [
        { id: "row-1", slug: apiEntry.slug, echo: input },
        { id: "row-2", slug: apiEntry.slug, echo: input },
      ],
    }),
    ...options,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

test("discovery endpoints (/health, /openapi.json, /v1/apis, /llms.txt) return HTTP 200 without payment", async () => {
  await withServer({}, async (base) => {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.apis, 12);

    const specRes = await fetch(`${base}/openapi.json`);
    assert.equal(specRes.status, 200);
    const spec = await specRes.json();
    assert.equal(spec.openapi, "3.1.0");
    assert.ok(spec.info.guidance);
    const sbPath = spec.paths["/v1/apis/socialblade-scraper/call"].post;
    assert.ok(sbPath["x-payment-info"]);
    assert.equal(sbPath["x-payment-info"].offers.length, 2);
    assert.deepEqual(
      sbPath["x-payment-info"].offers.map((o) => o.method),
      ["tempo", "stripe"]
    );

    const apisRes = await fetch(`${base}/v1/apis`);
    assert.equal(apisRes.status, 200);
    const apisJson = await apisRes.json();
    assert.equal(apisJson.apis.length, 12);

    const llmsRes = await fetch(`${base}/llms.txt`);
    assert.equal(llmsRes.status, 200);
    assert.match(await llmsRes.text(), /RapidAPI MPP Gateway/);
  });
});

test("unpaid POST returns HTTP 402 with Tempo USDC and Stripe SPT WWW-Authenticate: Payment challenges", async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/v1/apis/socialblade-scraper/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileUrls: [{ url: "https://www.youtube.com/@mkbhd" }] }),
    });
    assert.equal(res.status, 402);
    const wwwAuth = res.headers.get("www-authenticate");
    assert.ok(wwwAuth);
    const parsed = parseWwwAuthenticate(wwwAuth);
    assert.equal(parsed.length, 2);
    const tempo = parsed.find((c) => c.method === "tempo");
    const stripe = parsed.find((c) => c.method === "stripe");
    assert.equal(tempo.realm, REALM);
    assert.equal(tempo.intent, "charge");
    assert.equal(tempo.requestDecoded.amount, "0.025000");
    assert.equal(tempo.requestDecoded.apiHost, "socialblade-scraper.p.rapidapi.com");
    assert.equal(stripe.requestDecoded.amount, "0.50");
    assert.equal(stripe.requestDecoded.currency, "usd");
  });
});

test("valid Tempo USDC and Stripe SPT credentials return HTTP 200 with Payment-Receipt and block replay", async () => {
  await withServer({}, async (base) => {
    const unpaid = await fetch(`${base}/v1/apis/zillow-search-scraper1/call`, { method: "POST" });
    assert.equal(unpaid.status, 402);
    const challenges = parseWwwAuthenticate(unpaid.headers.get("www-authenticate"));

    for (const method of ["tempo", "stripe"]) {
      const ch = challenges.find((c) => c.method === method);
      const cred = createTestCredential(ch, SECRET, `agent:${method}`);
      const paid = await fetch(`${base}/v1/apis/zillow-search-scraper1/call`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: encodeAuthorizationHeader(cred),
        },
        body: JSON.stringify({ locations: ["Austin, TX"], listingType: "forSale", maxResults: 5 }),
      });
      assert.equal(paid.status, 200);
      const receiptHeader = paid.headers.get("payment-receipt");
      assert.ok(receiptHeader);
      const receipt = b64urlDecodeJson(receiptHeader);
      assert.equal(receipt.status, "success");
      assert.equal(receipt.method, method);
      assert.equal(receipt.challengeId, ch.id);
      const body = await paid.json();
      assert.equal(body.slug, "zillow-search-scraper1");
      assert.equal(body.apiHost, "zillow-search-scraper1.p.rapidapi.com");
      assert.equal(body.itemCount, 2);

      // Replaying the exact same credential must be rejected with HTTP 402
      const replay = await fetch(`${base}/v1/apis/zillow-search-scraper1/call`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: encodeAuthorizationHeader(cred),
        },
        body: JSON.stringify({ locations: ["Austin, TX"] }),
      });
      assert.equal(replay.status, 402);
      const replayBody = await replay.json();
      assert.equal(replayBody.error, "challenge_replayed");
    }
  });
});

test("tampered challenge binding or wrong resource is rejected with HTTP 402", async () => {
  await withServer({}, async (base) => {
    const unpaid = await fetch(`${base}/v1/apis/meta-ad-library-scraper/call`, { method: "POST" });
    const challenges = parseWwwAuthenticate(unpaid.headers.get("www-authenticate"));
    const tempo = challenges.find((c) => c.method === "tempo");
    const cred = createTestCredential(tempo, SECRET);

    // Using meta-ad-library-scraper challenge against zillow-search-scraper1 must fail resource binding
    const wrongResource = await fetch(`${base}/v1/apis/zillow-search-scraper1/call`, {
      method: "POST",
      headers: { Authorization: encodeAuthorizationHeader(cred) },
    });
    assert.equal(wrongResource.status, 402);
    assert.equal((await wrongResource.json()).error, "resource_mismatch");

    // Tampering with challenge ID must fail HMAC binding
    cred.challenge.id = "ch_tampered_id_0000000000000000000000";
    const tampered = await fetch(`${base}/v1/apis/meta-ad-library-scraper/call`, {
      method: "POST",
      headers: { Authorization: encodeAuthorizationHeader(cred) },
    });
    assert.equal(tampered.status, 402);
    assert.equal((await tampered.json()).error, "invalid_challenge_binding");
  });
});

test("callRapidApiEndpoint forwards X-RapidAPI-Key and X-RapidAPI-Host to upstream host", async () => {
  let captured = null;
  const mockFetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify([{ handle: "natgeo", followers: 280000000 }]),
    };
  };

  const result = await callRapidApiEndpoint(
    {
      name: "Instagram Profile Scraper",
      slug: "instagram-profile-scraper10",
      apiHost: "instagram-profile-scraper10.p.rapidapi.com",
      hubUrl: "https://rapidapi.com/benthepythondev0/api/instagram-profile-scraper10",
      method: "POST",
      route: "/",
      sampleInput: { usernames: ["natgeo"] },
    },
    {},
    { rapidApiKey: "test-key-123", fetchImpl: mockFetch }
  );

  assert.equal(captured.url, "https://instagram-profile-scraper10.p.rapidapi.com/");
  assert.equal(captured.init.headers["X-RapidAPI-Key"], "test-key-123");
  assert.equal(captured.init.headers["X-RapidAPI-Host"], "instagram-profile-scraper10.p.rapidapi.com");
  assert.equal(result.itemCount, 1);
  assert.equal(result.items[0].handle, "natgeo");
});
