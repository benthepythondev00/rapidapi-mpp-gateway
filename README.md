# RapidAPI MPP Gateway: HTTP 402 and MCP JSON-RPC Payments (Stripe SPT + Tempo USDC)

**RapidAPI MPP Gateway** is an MIT-licensed, zero-dependency Node.js and Python implementation of the **Machine Payments Protocol (MPP)** (`draft-httpauth-payment` and `draft-payment-transport-mcp`) that puts 12 live `benthepythondev0` RapidAPI APIs behind HTTP `402 Payment Required` and MCP JSON-RPC `-32042` paywalls. Autonomous AI agents can inspect `/openapi.json` (`x-payment-info`) for free and pay per call with **Tempo USDC** micropayments or **Stripe Shared Payment Tokens (SPT)** without subscribing to a monthly plan.

Built and maintained by [benthepythondev0](https://rapidapi.com/user/benthepythondev0) (also behind [Listingrail](https://listingrail.com/)). Every RapidAPI slug, host (`<slug>.p.rapidapi.com`), public Hub URL, and BASIC/PRO plan in `catalog.json` was verified against the live RapidAPI Hub on **2026-12-25**.

## How does Machine Payments Protocol (MPP) work with RapidAPI?

MPP turns HTTP `402 Payment Required` into a standard challenge-and-receipt flow using the IETF `Payment` HTTP Authentication Scheme so an AI agent can pay for a single RapidAPI call inside one request cycle:

1. **Discovery (free, HTTP 200):** The agent fetches `GET /openapi.json` (never paywalled, for MPPScan and `mpp.dev` indexing) or `GET /v1/apis` to read sample payloads and `x-payment-info` pricing offers.
2. **Challenge (HTTP 402):** The agent sends `POST /v1/apis/{slug}/call` without credentials. The gateway returns `402 Payment Required` with a `WWW-Authenticate: Payment` header containing HMAC-SHA256 bound challenges for both `tempo` (USDC) and `stripe` (SPT).
3. **Credential (retry):** The agent settles one challenge with its Tempo wallet or Stripe SPT and retries the request with `Authorization: Payment <base64url>`.
4. **Verification and upstream call (HTTP 200):** The gateway checks the challenge binding, expiry, replay nonce, and payment rail, forwards the JSON body to `https://<slug>.p.rapidapi.com/` with `X-RapidAPI-Key` and `X-RapidAPI-Host`, and returns the JSON rows alongside a `Payment-Receipt` header.

Over **Model Context Protocol (MCP)** JSON-RPC 2.0 (`src/mcp_server.mjs`), calling `call_api` without payment returns error code `-32042` (`httpStatus: 402`) with the same two challenges. Retrying with `params._meta["org.paymentauth/credential"]` executes the upstream RapidAPI call and returns the rows with `result._meta["org.paymentauth/receipt"]`.

## How do MPP rails compare to RapidAPI monthly plans?

| Access path | Auth mechanism | Payment rail | Best fit | Discovery format |
| --- | --- | --- | --- | --- |
| Direct RapidAPI Hub | `X-RapidAPI-Key` + `X-RapidAPI-Host` | Free BASIC (10 req/mo hard cap) or monthly PRO/ULTRA/MEGA | Recurring apps and pipelines with a RapidAPI account | [rapidapi.com/user/benthepythondev0](https://rapidapi.com/user/benthepythondev0) |
| RapidAPI Hosted MCP | RapidAPI subscription key | Monthly RapidAPI plan | MCP clients already subscribed on RapidAPI | [mcp.rapidapi.com](https://mcp.rapidapi.com/) |
| MPP HTTP 402 (`tempo`) | `Authorization: Payment` | Tempo USDC micropayments (`$0.01` to `$0.25` per call) | Autonomous agents paying per call with zero signup | `GET /openapi.json` (`x-payment-info`) |
| MPP HTTP 402 (`stripe`) | `Authorization: Payment` | Stripe Shared Payment Token (`$0.50` card batch) | Enterprise and fiat agent wallets using Stripe SPT | `GET /openapi.json` (`x-payment-info`) |
| MPP over MCP (`-32042`) | `_meta["org.paymentauth/credential"]` | Tempo USDC or Stripe SPT | MCP clients supporting `draft-payment-transport-mcp` | `server.json`, `tools/list` |

## Which benthepythondev0 RapidAPI APIs are pre-configured in catalog.json?

All 12 APIs below are live, public listings from [benthepythondev0](https://rapidapi.com/user/benthepythondev0) (818 public RapidAPI APIs total; Hub URLs and plan rates verified **2026-12-25**):

| RapidAPI Listing | Category | RapidAPI PRO Plan | Tempo USDC (1 call) | Stripe SPT ($0.50 batch) |
| --- | --- | --- | --- | --- |
| [SocialBlade Scraper](https://rapidapi.com/benthepythondev0/api/socialblade-scraper) | Social | `$19.00/mo` (1,700 calls) | `0.025 USDC` | `$0.50 USD` (25 calls) |
| [TikTok Profile Scraper](https://rapidapi.com/benthepythondev0/api/tiktok-profile-scraper2) | Social | `$14.99/mo` (2,600 calls) | `0.015 USDC` | `$0.50 USD` (40 calls) |
| [Instagram Profile Scraper](https://rapidapi.com/benthepythondev0/api/instagram-profile-scraper10) | Social | `$19.00/mo` (5,000 calls) | `0.010 USDC` | `$0.50 USD` (60 calls) |
| [Instagram Posts Scraper](https://rapidapi.com/benthepythondev0/api/instagram-posts-scraper) | Social | `$19.00/mo` (120 calls) | `0.200 USDC` | `$0.50 USD` (3 calls) |
| [Threads Profile Scraper](https://rapidapi.com/benthepythondev0/api/threads-profile-scraper) | Social | `$19.00/mo` (2,226 calls) | `0.020 USDC` | `$0.50 USD` (30 calls) |
| [YouTube Channel Videos Scraper](https://rapidapi.com/benthepythondev0/api/youtube-channel-videos-scraper) | Data | `$19.00/mo` (5,900 calls) | `0.010 USDC` | `$0.50 USD` (60 calls) |
| [YouTube Video Metadata Scraper](https://rapidapi.com/benthepythondev0/api/youtube-video-metadata-scraper) | Social | `$9.99/mo` (1,950 calls) | `0.015 USDC` | `$0.50 USD` (40 calls) |
| [X (Twitter) Profile Scraper](https://rapidapi.com/benthepythondev0/api/x-twitter-profile-scraper) | Social | `$9.99/mo` (1,950 calls) | `0.015 USDC` | `$0.50 USD` (40 calls) |
| [Meta Ad Library Scraper](https://rapidapi.com/benthepythondev0/api/meta-ad-library-scraper) | Advertising | `$14.99/mo` (1,500 calls) | `0.025 USDC` | `$0.50 USD` (25 calls) |
| [LinkedIn Jobs Scraper](https://rapidapi.com/benthepythondev0/api/linkedin-jobs-scraper4) | Jobs | `$4.99/mo` (377 calls) | `0.030 USDC` | `$0.50 USD` (20 calls) |
| [Zillow Search Scraper](https://rapidapi.com/benthepythondev0/api/zillow-search-scraper1) | Real Estate | `$9.99/mo` (3,333 calls) | `0.010 USDC` | `$0.50 USD` (60 calls) |
| [Craigslist Real Estate Scraper](https://rapidapi.com/benthepythondev0/api/craigslist-real-estate-scraper) | Real Estate | `$24.99/mo` (124 calls) | `0.250 USDC` | `$0.50 USD` (2 calls) |

## How do you run the RapidAPI MPP gateway locally?

No `npm install` is required for the core gateway, MCP server, or automated tests (Node.js 20+ and Python 3.10+ standard libraries only).

```bash
git clone https://github.com/benthepythondev00/rapidapi-mpp-gateway.git
cd rapidapi-mpp-gateway

# Run the automated HTTP 402 and MCP -32042 test suites
npm test
python3 -m unittest discover -s tests -p "test_*.py" -v

# Run the self-contained 402 -> Credential -> 200 Receipt demo
node examples/client-402-flow.mjs
```

### Start the HTTP 402 gateway against live RapidAPI and Stripe

```bash
export RAPIDAPI_KEY="your-rapidapi-key"
export MPP_SECRET_KEY="$(openssl rand -hex 32)"
export MPP_REALM="your-gateway.example.com"
export MPP_BASE_URL="https://your-gateway.example.com"
export STRIPE_SECRET_KEY="sk_live_..."
export MPP_TEMPO_RECIPIENT="0xYourTempoWalletAddress"

npm start
```

Inspect the live OpenAPI 3.1 discovery document and 402 challenge headers:

```bash
bash examples/curl-quickstart.sh http://localhost:4242
```

### Use with the official `mppx` SDK

`examples/mppx-server.mjs` wires `mppx/server` (`stripe.spt` + `tempo.charge`) directly in front of any RapidAPI endpoint in `catalog.json`:

```bash
npm install mppx stripe
node examples/mppx-server.mjs
```

### Start the MCP JSON-RPC `-32042` stdio server

```bash
RAPIDAPI_KEY="your-rapidapi-key" MPP_SECRET_KEY="$(openssl rand -hex 32)" npm run start:mcp
```

## Security and protocol guarantees

- **Challenge binding (`draft-httpauth-payment`):** Every challenge ID is an HMAC-SHA256 digest over `(realm, method, intent, request, expires)`. Tampering with the amount, currency, resource path, or expiry invalidates the credential.
- **Replay protection:** `ReplayGuard` records redeemed challenge IDs until expiry and rejects duplicate submissions with HTTP `402` (`challenge_replayed`).
- **Discovery never paywalled:** `GET /health`, `GET /openapi.json`, `GET /v1/apis`, and `GET /llms.txt` always return HTTP `200` so MPPScan, `mpp.dev`, and AI agents can inspect `x-payment-info` offers before spending.
- **Honest scope:** Live on-chain Tempo settlement requires configuring a Tempo verifier callback or running `examples/mppx-server.mjs` with `mppx`. Local CI tests use opt-in `allowTestProofs` (disabled by default in production).

## Related live products

- **RapidAPI Provider Profile:** [https://rapidapi.com/user/benthepythondev0](https://rapidapi.com/user/benthepythondev0) (818 public RapidAPI APIs with free BASIC and monthly PRO/ULTRA/MEGA plans)
- **RapidAPI Hosted MCP:** [https://mcp.rapidapi.com/](https://mcp.rapidapi.com/) (managed remote MCP transport for RapidAPI listings)
- **Listingrail:** [https://listingrail.com/](https://listingrail.com/) (direct 24-portal real estate listings API, monitors, and bulk data feeds)

## License

MIT. See [LICENSE](LICENSE).
