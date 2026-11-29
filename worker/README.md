# Saudi Aloula HLS relay

This Worker exposes stable playlist entry points:

- `/quran` — Saudi Quran channel
- `/sunna` — Saudi Sunnah channel

It obtains the current HLS URL from the Aloula player API on each request and proxies the HLS playlists/segments so short-lived upstream URLs are not placed in the IPTV M3U file.

## Deploy

1. Create a free Cloudflare account and open Workers & Pages.
2. Create a Worker named `saudi-aloula-iptv`.
3. Deploy the contents of `src/index.js` (or deploy this folder with Wrangler).
4. Test:
   - `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/quran`
   - `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/sunna`
5. Only after both URLs return playable HLS playlists, replace the two Saudi HD entries in `playlist.m3u` with those Worker URLs.

## Important

This is an initial relay implementation based on the public Streamlink Aloula plugin API flow. It has not yet been deployed or end-to-end tested against the user's IPTV app. Upstream CDN hostnames can change; if that happens, update the allowlist in `src/index.js`. Do not publish any temporary signed upstream URLs.
