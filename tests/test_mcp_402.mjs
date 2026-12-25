import assert from "node:assert/strict";
import test from "node:test";

import { createMcpHandler } from "../src/mcp_server.mjs";
import {
  MCP_CREDENTIAL_META_KEY,
  MCP_PAYMENT_REQUIRED_CODE,
  MCP_RECEIPT_META_KEY,
  createTestCredential,
} from "../src/mpp.mjs";

const SECRET = "mcp-rapidapi-test-secret-2026";
const REALM = "mcp.rapidapi-mpp.local";

test("MCP tools/list exposes list_apis, estimate_api_cost, and call_api", async () => {
  const handle = createMcpHandler({ secretKey: SECRET, realm: REALM });
  const init = await handle({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(init.result.serverInfo.name, "rapidapi-mpp-gateway");

  const list = await handle({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, ["list_apis", "estimate_api_cost", "call_api"]);

  const listed = await handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "list_apis", arguments: { category: "Real Estate" } },
  });
  const parsed = JSON.parse(listed.result.content[0].text);
  assert.equal(parsed.apis.length, 2);

  const est = await handle({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "estimate_api_cost", arguments: { slug: "socialblade-scraper", calls: 20 } },
  });
  const estJson = JSON.parse(est.result.content[0].text);
  assert.equal(estJson.slug, "socialblade-scraper");
  assert.equal(estJson.calls, 20);
});

test("MCP call_api returns -32042 challenge then succeeds with _meta credential and receipt", async () => {
  const handle = createMcpHandler({
    secretKey: SECRET,
    realm: REALM,
    allowTestProofs: true,
    executeApi: async (apiEntry) => ({
      api: apiEntry.name,
      slug: apiEntry.slug,
      apiHost: apiEntry.apiHost,
      hubUrl: apiEntry.hubUrl,
      itemCount: 1,
      items: [{ title: "Austin 3BR Home", price: 540000 }],
    }),
  });

  // Step 1: Unpaid call returns JSON-RPC -32042 with httpStatus 402
  const unpaid = await handle({
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: {
      name: "call_api",
      arguments: { slug: "zillow-search-scraper1" },
    },
  });
  assert.equal(unpaid.error.code, MCP_PAYMENT_REQUIRED_CODE);
  assert.equal(unpaid.error.data.httpStatus, 402);
  assert.equal(unpaid.error.data.challenges.length, 2);

  // Step 2: Retry with _meta["org.paymentauth/credential"]
  const stripeChallenge = unpaid.error.data.challenges.find((c) => c.method === "stripe");
  const cred = createTestCredential(stripeChallenge, SECRET, "mcp:test-agent");
  const paid = await handle({
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: {
      name: "call_api",
      arguments: { slug: "zillow-search-scraper1" },
      _meta: {
        [MCP_CREDENTIAL_META_KEY]: cred,
      },
    },
  });
  assert.equal(paid.error, undefined);
  assert.ok(paid.result._meta[MCP_RECEIPT_META_KEY]);
  assert.equal(paid.result._meta[MCP_RECEIPT_META_KEY].method, "stripe");
  assert.equal(paid.result._meta[MCP_RECEIPT_META_KEY].status, "success");
  const payload = JSON.parse(paid.result.content[0].text);
  assert.equal(payload.slug, "zillow-search-scraper1");
  assert.equal(payload.itemCount, 1);
});
