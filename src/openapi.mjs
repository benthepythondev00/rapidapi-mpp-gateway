export function buildOpenApiSpec(catalog, baseUrl = "http://localhost:4242") {
  const paths = {
    "/health": {
      get: {
        summary: "Gateway health check",
        operationId: "getHealth",
        responses: {
          "200": {
            description: "Gateway is running",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    protocol: { type: "string" },
                    apis: { type: "integer" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/v1/apis": {
      get: {
        summary: "List RapidAPI APIs available over MPP HTTP 402",
        operationId: "listApis",
        responses: {
          "200": {
            description: "Catalog of benthepythondev0 RapidAPI APIs with MPP pricing and Hub links",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    publisher: { type: "string" },
                    verifiedAt: { type: "string" },
                    apis: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
        },
      },
    },
  };

  for (const apiEntry of catalog.apis) {
    paths[`/v1/apis/${apiEntry.slug}/call`] = {
      post: {
        summary: `Call ${apiEntry.name} via RapidAPI`,
        description: `Forwards a structured JSON request to ${apiEntry.apiHost} (${apiEntry.hubUrl}). Protected by Machine Payments Protocol (HTTP 402 WWW-Authenticate: Payment) supporting Tempo USDC micropayments and Stripe Shared Payment Tokens (SPT).`,
        operationId: `call_${apiEntry.slug.replace(/-/g, "_")}`,
        "x-payment-info": {
          offers: [
            {
              method: "tempo",
              intent: "charge",
              amount: apiEntry.mppUsdcAmount,
              currency: "USDC",
              description: `${apiEntry.defaultCallsIncluded} live call to ${apiEntry.apiHost} via Tempo USDC`,
            },
            {
              method: "stripe",
              intent: "charge",
              amount: apiEntry.mppStripeAmount,
              currency: "USD",
              description: `Up to ${apiEntry.stripeBatchCallsIncluded} calls batch credit via Stripe Shared Payment Token (SPT)`,
            },
          ],
        },
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                description: "RapidAPI endpoint JSON body. Defaults to sampleInput when omitted.",
                example: apiEntry.sampleInput,
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Structured JSON rows returned from RapidAPI with Payment-Receipt header",
            headers: {
              "Payment-Receipt": {
                description: "Base64url-encoded MPP payment receipt JSON",
                schema: { type: "string" },
              },
            },
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    api: { type: "string" },
                    slug: { type: "string" },
                    apiHost: { type: "string" },
                    hubUrl: { type: "string" },
                    itemCount: { type: "integer" },
                    items: { type: "array", items: { type: "object" } },
                    receipt: { type: "object" },
                  },
                },
              },
            },
          },
          "402": {
            description: "Payment Required (IETF Payment HTTP Authentication Scheme)",
            headers: {
              "WWW-Authenticate": {
                description: "One or more Payment challenges (tempo USDC and stripe SPT)",
                schema: { type: "string" },
              },
            },
          },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "RapidAPI MPP Gateway (HTTP 402 + Stripe SPT & Tempo USDC)",
      version: "1.0.0",
      description:
        "Machine Payments Protocol (MPP) HTTP 402 and MCP JSON-RPC -32042 gateway for 12 live benthepythondev0 RapidAPI APIs. Agents can inspect /openapi.json and /v1/apis without payment, then pay per call with Tempo USDC or Stripe Shared Payment Tokens.",
      guidance:
        "Call GET /v1/apis to inspect available RapidAPI listings and sample inputs. POST /v1/apis/{slug}/call without Authorization to receive HTTP 402 WWW-Authenticate: Payment challenges for Tempo USDC and Stripe SPT, then retry with Authorization: Payment <base64url>.",
      contact: {
        name: "benthepythondev0",
        url: catalog.publisherUrl,
      },
      license: {
        name: "MIT",
        url: "https://opensource.org/licenses/MIT",
      },
    },
    servers: [{ url: baseUrl }],
    paths,
  };
}
