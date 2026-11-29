const API = "https://aloula.faulio.com";
const SITE_ORIGIN = "https://www.aloula.sa";
const CHANNELS = { quran: "quran", sunna: "sunna" };
const ALLOWED_HOSTS = ["kwikmotion.com", "akamaized.net", "edgenextcdn.net"];

function cors(headers = {}) {
  return {
    ...headers,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Origin, Accept",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
  };
}

function isAllowed(url) {
  return ALLOWED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith("." + host));
}

function proxiedUrl(url, workerOrigin) {
  return workerOrigin + "/proxy?url=" + encodeURIComponent(url.toString());
}

function rewritePlaylist(text, baseUrl, workerOrigin) {
  // Rewrite URI attributes (e.g. encryption keys and alternate renditions).
  let output = text.replace(/URI="([^"]+)"/g, (_match, value) => {
    const absolute = new URL(value, baseUrl);
    return 'URI="' + proxiedUrl(absolute, workerOrigin) + '"';
  });

  // Rewrite media and variant playlist lines.
  output = output.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const absolute = new URL(trimmed, baseUrl);
    return proxiedUrl(absolute, workerOrigin);
  }).join("\n");

  return output;
}

async function getChannelMaster(slug) {
  const channelResponse = await fetch(API + "/api/v1/channels", {
    headers: { "Origin": SITE_ORIGIN, "Referer": SITE_ORIGIN + "/" },
    cf: { cacheTtl: 0 },
  });
  if (!channelResponse.ok) throw new Error("Channel directory returned HTTP " + channelResponse.status);
  const channels = await channelResponse.json();
  const channel = channels.find((item) => item.url === slug && item.has_live);
  if (!channel) throw new Error("Live channel not found: " + slug);

  const playerResponse = await fetch(API + "/api/v1.1/channels/" + channel.id + "/player", {
    headers: { "Origin": SITE_ORIGIN, "Referer": SITE_ORIGIN + "/" },
    cf: { cacheTtl: 0 },
  });
  if (!playerResponse.ok) throw new Error("Player API returned HTTP " + playerResponse.status);
  const player = await playerResponse.json();
  const master = player?.streams?.hls;
  if (!master) throw new Error("The player API did not return an HLS stream");
  return master;
}

async function proxy(request, url) {
  if (!isAllowed(url)) return new Response("Upstream host is not on the allowlist", { status: 403 });
  const headers = new Headers({
    "Origin": SITE_ORIGIN,
    "Referer": SITE_ORIGIN + "/",
    "Accept-Encoding": "identity",
  });
  const range = request.headers.get("Range");
  if (range) headers.set("Range", range);

  const upstream = await fetch(url.toString(), {
    method: request.method === "HEAD" ? "HEAD" : "GET",
    headers,
    redirect: "follow",
    cf: { cacheTtl: 0 },
  });
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  responseHeaders.set("Cache-Control", "no-store");

  const type = upstream.headers.get("content-type") || "";
  const looksLikePlaylist = type.includes("mpegurl") || url.pathname.endsWith(".m3u8");
  if (upstream.ok && looksLikePlaylist && request.method !== "HEAD") {
    const body = await upstream.text();
    const rewritten = rewritePlaylist(body, url, new URL(request.url).origin);
    responseHeaders.set("Content-Type", "application/vnd.apple.mpegurl");
    return new Response(rewritten, { status: upstream.status, headers: cors(Object.fromEntries(responseHeaders)) });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: cors(Object.fromEntries(responseHeaders)),
  });
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors() });
    const requestUrl = new URL(request.url);

    try {
      if (requestUrl.pathname === "/quran" || requestUrl.pathname === "/sunna") {
        const slug = CHANNELS[requestUrl.pathname.slice(1)];
        const masterUrl = await getChannelMaster(slug);
        return proxy(request, new URL(masterUrl));
      }

      if (requestUrl.pathname === "/proxy") {
        const raw = requestUrl.searchParams.get("url");
        if (!raw) return new Response("Missing url parameter", { status: 400 });
        let target;
        try { target = new URL(raw); } catch { return new Response("Invalid URL", { status: 400 }); }
        return proxy(request, target);
      }

      return new Response("Saudi Aloula HLS relay is running. Use /quran or /sunna.", {
        headers: cors({ "Content-Type": "text/plain; charset=utf-8" }),
      });
    } catch (error) {
      return new Response("Stream relay error: " + error.message, {
        status: 502,
        headers: cors({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }),
      });
    }
  },
};
