#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ReplayGuard,
  buildChallenges,
  encodeReceiptHeader,
  formatWwwAuthenticate,
  parseAuthorizationHeader,
  verifyCredential,
} from "./mpp.mjs";
import { buildOpenApiSpec } from "./openapi.mjs";
import { callRapidApiEndpoint } from "./rapidapi.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

export function loadCatalog(catalogPath = path.join(REPO_ROOT, "catalog.json")) {
  return JSON.parse(fs.readFileSync(catalogPath, "utf8"));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

export function createGatewayServer(options = {}) {
  const catalog = options.catalog || loadCatalog();
  const apisBySlug = new Map(catalog.apis.map((a) => [a.slug, a]));
  const replayGuard = options.replayGuard || new ReplayGuard();
  const secretKey = options.secretKey || process.env.MPP_SECRET_KEY || "dev-mpp-secret-change-in-production";
  const realm = options.realm || process.env.MPP_REALM || "rapidapi-mpp-gateway.local";
  const baseUrl = options.baseUrl || process.env.MPP_BASE_URL || "http://localhost:4242";
  const executeApi = options.executeApi || callRapidApiEndpoint;
  const llmsPath = path.join(REPO_ROOT, "llms.txt");

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", baseUrl);
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        protocol: "MPP/draft-httpauth-payment",
        rails: ["tempo", "stripe"],
        apis: catalog.apis.length,
        verifiedAt: catalog.verifiedAt,
      });
    }

    if (req.method === "GET" && pathname === "/openapi.json") {
      return sendJson(res, 200, buildOpenApiSpec(catalog, baseUrl));
    }

    if (req.method === "GET" && pathname === "/llms.txt") {
      const content = fs.existsSync(llmsPath) ? fs.readFileSync(llmsPath, "utf8") : "# RapidAPI MPP Gateway\n";
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(content);
    }

    if (req.method === "GET" && pathname === "/v1/apis") {
      return sendJson(res, 200, {
        publisher: catalog.publisher,
        publisherUrl: catalog.publisherUrl,
        verifiedAt: catalog.verifiedAt,
        apis: catalog.apis,
      });
    }

    const callMatch = pathname.match(/^\/v1\/apis\/([a-z0-9-]+)\/call$/);
    if (req.method === "POST" && callMatch) {
      const slug = callMatch[1];
      const apiEntry = apisBySlug.get(slug);
      if (!apiEntry) {
        return sendJson(res, 404, { error: "api_not_found", slug });
      }

      const authHeader = req.headers.authorization;
      if (!authHeader) {
        const challenges = buildChallenges(apiEntry, {
          realm,
          secretKey,
          ttlSeconds: options.ttlSeconds,
          nowMs: options.nowMs,
        });
        return sendJson(
          res,
          402,
          {
            error: "payment_required",
            protocol: "MPP",
            api: apiEntry.name,
            slug: apiEntry.slug,
            apiHost: apiEntry.apiHost,
            hubUrl: apiEntry.hubUrl,
            challenges: challenges.map(({ requestDecoded, ...wire }) => ({
              ...wire,
              details: requestDecoded,
            })),
          },
          { "WWW-Authenticate": formatWwwAuthenticate(challenges) }
        );
      }

      let credential;
      try {
        credential = parseAuthorizationHeader(authHeader);
      } catch (err) {
        return sendJson(res, 400, { error: "invalid_authorization_header", message: err.message });
      }
      if (!credential) {
        return sendJson(res, 400, {
          error: "invalid_authorization_scheme",
          message: "Expected Authorization: Payment <base64url>.",
        });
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
        return sendJson(
          res,
          402,
          {
            error: verification.error,
            message: verification.message,
            challenges: freshChallenges.map(({ requestDecoded, ...wire }) => ({
              ...wire,
              details: requestDecoded,
            })),
          },
          { "WWW-Authenticate": formatWwwAuthenticate(freshChallenges) }
        );
      }

      let input = {};
      try {
        input = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { error: "invalid_json_body", message: err.message });
      }

      try {
        const result = await executeApi(apiEntry, input, {
          callsIncluded: verification.request.callsIncluded,
          receipt: verification.receipt,
        });
        return sendJson(
          res,
          200,
          { ...result, receipt: verification.receipt },
          { "Payment-Receipt": encodeReceiptHeader(verification.receipt) }
        );
      } catch (err) {
        return sendJson(res, 502, {
          error: "upstream_rapidapi_error",
          message: err.message,
          receipt: verification.receipt,
        });
      }
    }

    return sendJson(res, 404, { error: "not_found", path: pathname });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4242);
  const server = createGatewayServer();
  server.listen(port, () => {
    console.log(`RapidAPI MPP Gateway listening on http://localhost:${port} (GET /openapi.json, POST /v1/apis/{slug}/call)`);
  });
}
