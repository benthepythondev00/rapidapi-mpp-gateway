/**
 * Upstream RapidAPI caller forwarding X-RapidAPI-Key and X-RapidAPI-Host
 * to https://<apiHost><route>.
 */
export async function callRapidApiEndpoint(apiEntry, input = {}, options = {}) {
  const rapidApiKey = options.rapidApiKey || process.env.RAPIDAPI_KEY;
  if (!rapidApiKey) {
    throw new Error("RAPIDAPI_KEY environment variable is required for live RapidAPI calls.");
  }

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number(options.timeoutMs || process.env.RAPIDAPI_TIMEOUT_MS || 120000);
  const route = apiEntry.route || "/";
  const url = `https://${apiEntry.apiHost}${route.startsWith("/") ? route : `/${route}`}`;
  const payload = input && Object.keys(input).length > 0 ? input : apiEntry.sampleInput || {};

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, {
      method: apiEntry.method || "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-RapidAPI-Key": rapidApiKey,
        "X-RapidAPI-Host": apiEntry.apiHost,
      },
      body: (apiEntry.method || "POST").toUpperCase() === "GET" ? undefined : JSON.stringify(payload),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  const rawText = await res.text();
  let parsed;
  try {
    parsed = rawText ? JSON.parse(rawText) : [];
  } catch {
    parsed = { rawText };
  }

  if (!res.ok) {
    const err = new Error(`RapidAPI upstream ${apiEntry.apiHost} returned HTTP ${res.status}`);
    err.status = res.status;
    err.upstreamBody = parsed;
    throw err;
  }

  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : Array.isArray(parsed?.data)
        ? parsed.data
        : [parsed];

  return {
    api: apiEntry.name,
    slug: apiEntry.slug,
    apiHost: apiEntry.apiHost,
    hubUrl: apiEntry.hubUrl,
    itemCount: items.length,
    items,
  };
}
