#!/usr/bin/env node
import readline from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadCatalog } from "./http_server.mjs";
import {
  MCP_CREDENTIAL_META_KEY,
  MCP_RECEIPT_META_KEY,
  ReplayGuard,
  buildChallenges,
  buildMcpPaymentRequiredError,
  verifyCredential,
} from "./mpp.mjs";
import { callRapidApiEndpoint } from "./rapidapi.mjs";

const SERVER_INFO = {
  name: "rapidapi-mpp-gateway",
  version: "1.0.0",
};

export function createMcpHandler(options = {}) {
  const catalog = options.catalog || loadCatalog();
  const apisBySlug = new Map(catalog.apis.map((a) => [a.slug, a]));
  const replayGuard = options.replayGuard || new ReplayGuard();
  const secretKey = options.secretKey || process.env.MPP_SECRET_KEY || "dev-mpp-secret-change-in-production";
  const realm = options.realm || process.env.MPP_REALM || "rapidapi-mpp-gateway.local";
  const executeApi = options.executeApi || callRapidApiEndpoint;

  const tools = [
    {
      name: "list_apis",
      description:
        "List the 12 verified benthepythondev0 RapidAPI APIs with live BASIC/PRO plan rates and MPP Stripe/USDC pricing (free, no payment required).",
      inputSchema: {
        type: "object",
        properties: {
          category: {
            type: "string",
            description: "Optional category filter (e.g. Social, Real Estate, Advertising, Jobs, Data).",
          },
        },
      },
    },
    {
      name: "estimate_api_cost",
      description:
        "Estimate request cost for a benthepythondev0 RapidAPI API comparing RapidAPI PRO monthly plans, Tempo USDC MPP per-call charge, and Stripe SPT batch (free, no payment required).",
      inputSchema: {
        type: "object",
        properties: {
          slug: { type: "string", description: "RapidAPI slug from list_apis (e.g. socialblade-scraper, zillow-search-scraper1)." },
          calls: { type: "integer", description: "Number of API calls to estimate.", default: 25 },
        },
        required: ["slug"],
      },
    },
    {
      name: "call_api",
      description:
        "Call a benthepythondev0 RapidAPI endpoint over MPP JSON-RPC. Returns error -32042 with HTTP 402 payment challenges (Tempo USDC and Stripe SPT) until retried with _meta['org.paymentauth/credential'].",
      inputSchema: {
        type: "object",
        properties: {
          slug: { type: "string", description: "RapidAPI slug (e.g. socialblade-scraper, instagram-profile-scraper10, zillow-search-scraper1)." },
          input: { type: "object", description: "JSON request body for the RapidAPI endpoint. Defaults to catalog sampleInput when omitted." },
        },
        required: ["slug"],
      },
    },
  ];

  return async function handleMessage(msg) {
    if (!msg || typeof msg !== "object") return null;
    const id = msg.id ?? null;

    if (msg.method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }

    if (msg.method === "notifications/initialized") {
      return null;
    }

    if (msg.method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools } };
    }

    if (msg.method === "tools/call") {
      const params = msg.params || {};
      const name = params.name;
      const args = params.arguments || {};

      if (name === "list_apis") {
        const cat = args.category ? String(args.category).toLowerCase() : null;
        const rows = catalog.apis
          .filter((a) => !cat || a.category.toLowerCase() === cat)
          .map((a) => ({
            slug: a.slug,
            name: a.name,
            category: a.category,
            apiHost: a.apiHost,
            hubUrl: a.hubUrl,
            subscriptionsCount: a.subscriptionsCount,
            proPlanUsd: a.proPlanUsd,
            proPlanRequests: a.proPlanRequests,
            mppUsdcAmount: a.mppUsdcAmount,
            mppStripeAmount: a.mppStripeAmount,
          }));
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify({ verifiedAt: catalog.verifiedAt, apis: rows }, null, 2) }] },
        };
      }

      if (name === "estimate_api_cost") {
        const apiEntry = apisBySlug.get(String(args.slug || ""));
        if (!apiEntry) {
          return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown API slug: ${args.slug}` } };
        }
        const calls = Math.max(1, Number(args.calls || 25));
        const rapidApiProEffectiveUsd = Number((calls * apiEntry.proPerRequestUsd).toFixed(4));
        const mppTempoTotalUsd = Number((calls * Number(apiEntry.mppUsdcAmount)).toFixed(4));
        const stripeBatches = Math.ceil(calls / apiEntry.stripeBatchCallsIncluded);
        const mppStripeTotalUsd = Number((stripeBatches * Number(apiEntry.mppStripeAmount)).toFixed(2));
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    api: apiEntry.name,
                    slug: apiEntry.slug,
                    hubUrl: apiEntry.hubUrl,
                    calls,
                    rapidApiBasicFreeQuota: `${apiEntry.freeRequestsPerMonth} calls/month (hard cap)`,
                    rapidApiProPlan: `$${apiEntry.proPlanUsd}/mo for ${apiEntry.proPlanRequests} calls ($${apiEntry.proPerRequestUsd}/call; effective $${rapidApiProEffectiveUsd} for ${calls} calls)`,
                    mppTempoUsdc: `${apiEntry.mppUsdcAmount} USDC/call ($${mppTempoTotalUsd} total, zero subscription)`,
                    mppStripeSpt: `$${apiEntry.mppStripeAmount} USD per ${apiEntry.stripeBatchCallsIncluded}-call batch ($${mppStripeTotalUsd} for ${calls} calls)`,
                  },
                  null,
                  2
                ),
              },
            ],
          },
        };
      }

      if (name === "call_api") {
        const apiEntry = apisBySlug.get(String(args.slug || ""));
        if (!apiEntry) {
          return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown API slug: ${args.slug}` } };
        }
        const meta = params._meta || {};
        const credential = meta[MCP_CREDENTIAL_META_KEY];
        if (!credential) {
          const challenges = buildChallenges(apiEntry, { realm, secretKey, nowMs: options.nowMs });
          return buildMcpPaymentRequiredError(id, challenges, apiEntry);
        }

        const verification = await verifyCredential(credential, {
          realm,
          secretKey,
          expectedResource: `/v1/apis/${apiEntry.slug}/call`,
          replayGuard,
          allowTestProofs: options.allowTestProofs,
          railVerifier: options.railVerifier,
          nowMs: options.nowMs,
        });
        if (!verification.ok) {
          const freshChallenges = buildChallenges(apiEntry, { realm, secretKey, nowMs: options.nowMs });
          const errResp = buildMcpPaymentRequiredError(id, freshChallenges, apiEntry);
          errResp.error.data.reason = verification.error;
          errResp.error.message = verification.message;
          return errResp;
        }

        try {
          const result = await executeApi(apiEntry, args.input || apiEntry.sampleInput, {
            callsIncluded: verification.request.callsIncluded,
            receipt: verification.receipt,
          });
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
              _meta: {
                [MCP_RECEIPT_META_KEY]: verification.receipt,
              },
            },
          };
        } catch (err) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32000, message: `Upstream RapidAPI call failed: ${err.message}` },
          };
        }
      }

      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    }

    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unsupported method: ${msg.method}` } };
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const handleMessage = createMcpHandler();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const reply = await handleMessage(msg);
      if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } })}\n`
      );
    }
  });
}
