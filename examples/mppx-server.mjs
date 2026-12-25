/**
 * Production example wiring the official `mppx` SDK (Stripe SPT + Tempo USDC)
 * in front of any benthepythondev0 RapidAPI endpoint.
 *
 * Install optional deps first:
 *   npm install mppx stripe
 *
 * Required env vars:
 *   STRIPE_SECRET_KEY, MPP_SECRET_KEY, MPP_TEMPO_RECIPIENT, RAPIDAPI_KEY
 */
import http from "node:http";
import Stripe from "stripe";
import { Mppx, stripe, tempo } from "mppx/server";

import { loadCatalog } from "../src/http_server.mjs";
import { callRapidApiEndpoint } from "../src/rapidapi.mjs";

const catalog = loadCatalog();
const apiEntry = catalog.apis.find((a) => a.slug === "socialblade-scraper");

const payment = Mppx.create({
  secretKey: process.env.MPP_SECRET_KEY,
  methods: [
    stripe.spt({
      client: new Stripe(process.env.STRIPE_SECRET_KEY),
      currency: "usd",
      decimals: 2,
      networkId: process.env.MPP_STRIPE_NETWORK_ID || "internal",
      paymentMethodTypes: ["card"],
    }),
    tempo.charge({
      currencies: [process.env.MPP_TEMPO_CURRENCY || "0x20c000000000000000000000b9537d11c60E8b50"],
      decimals: 6,
      recipient: process.env.MPP_TEMPO_RECIPIENT,
      testnet: process.env.MPP_TEMPO_TESTNET === "1",
    }),
  ],
});

const server = http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== `/v1/apis/${apiEntry.slug}/call`) {
    res.writeHead(404, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "not_found" }));
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString("utf8");
  const webReq = new Request(`http://localhost:${process.env.PORT || 4242}${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: rawBody || "{}",
  });

  const paid = await payment.charge({ amount: apiEntry.mppUsdcAmount })(webReq);
  if (paid.status === 402) {
    res.writeHead(402, Object.fromEntries(paid.challenge.headers.entries()));
    return res.end(await paid.challenge.text());
  }

  const result = await callRapidApiEndpoint(apiEntry, rawBody ? JSON.parse(rawBody) : apiEntry.sampleInput);
  const finalRes = paid.withReceipt(Response.json(result));
  res.writeHead(finalRes.status, Object.fromEntries(finalRes.headers.entries()));
  res.end(await finalRes.text());
});

const port = Number(process.env.PORT || 4242);
server.listen(port, () => {
  console.log(`mppx RapidAPI gateway running on http://localhost:${port}/v1/apis/${apiEntry.slug}/call`);
});
