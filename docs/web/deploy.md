# Web: deploy and real-device check (both flows)

Files: `web/deploy/deploy.sh` (run as `npm run deploy` from `web/`), `nginx-web.conf`, `nginx-web-headers.conf`. Same approach as the backend (docs/backend/deploy.md): build on the owner's machine, rsync a release, switch a symlink. The page is static, so nothing restarts.

## Layout on the server (same VPS as the API)

| Path | What |
|---|---|
| `/var/www/picplease.app/releases/<commit>_<UTC time>/` | One build: the contents of `web/dist/browser` (`index.html`, the hashed `main-*.js`, `chunk-*.js` and `styles-*.css` at the top level, `manifest.webmanifest`, `.well-known/`) plus `version.json`. Owned by `deploy`, world-readable. The newest 5 are kept. |
| `/var/www/picplease.app/current` | Symlink to the live release; the Nginx `root`. |
| `/etc/nginx/snippets/picplease-web-headers.conf` | Security headers, included in every location. |

## One-time setup (as root, once)

1. Web root:
   ```
   mkdir -p /var/www/picplease.app/releases && chown -R deploy:deploy /var/www/picplease.app
   ```
2. Headers snippet: copy `web/deploy/nginx-web-headers.conf` to `/etc/nginx/snippets/picplease-web-headers.conf`.
3. In the `picplease.app` 443 server block (keep the Certbot certificate lines), replace the placeholder content with `web/deploy/nginx-web.conf`. The port 80 block keeps Certbot's redirect and ACME challenge. Then `nginx -t && systemctl reload nginx`.
4. R2 CORS on `picplease-photos-prod` (owner; PUT done 2026-11-19, GET added 2026-12-27): `AllowedOrigins` `https://picplease.app`, `AllowedMethods` `PUT`, `GET`, `AllowedHeaders` `content-type`, `MaxAgeSeconds` 3600. Uploads send only `content-type`, the one header the API signs. The traveler (`/ask`) needs `GET` because it fetches the photo bytes; without it the browser blocks the download ("No 'Access-Control-Allow-Origin' header"). The dev bucket has the same rule (done 2026-12-27). To try the page on a computer against the dev bucket, add `http://localhost:5173` to the dev bucket's rule only (and set the local API's `WEB_ORIGIN` to it).

The first `npm run deploy` then installs the first release.

## When the Nginx files change (as root, by hand)

`npm run deploy` copies only the build; it never touches Nginx. After a commit that changes `web/deploy/nginx-web-headers.conf` or `web/deploy/nginx-web.conf`, repeat steps 2 and 3 above on the VPS (for the server block, paste the whole file again, keeping the Certbot certificate lines), then `nginx -t && systemctl reload nginx`. Check from any machine:

```
curl -sI https://picplease.app/ask | grep -i content-security-policy
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" https://picplease.app/manifest.webmanifest
```

The CSP should match the snippet in the repo, and every row of "What is served" should answer as listed. A stale server copy fails quietly: on 2026-12-27 the live CSP had no `manifest-src` and `/manifest.webmanifest` returned 404, while the repo had both.

## Each deploy (owner's machine, from `web/`)

```
npm run deploy
```

Needs Node 24, SSH access as `deploy`, a clean committed tree, and no `.env.local` or `.env.production.local` (they would override the production values in `.env.production`). Steps: lint, test, build (with the size and dist checks), write `dist/browser/version.json` with the commit, check the bundles point at `https://api.picplease.app`, rsync the release, switch `current`, prune, then poll `https://picplease.app/version.json` until it shows the commit. `DEPLOY_HOST` (`npm run deploy` defaults it to `picplease`, an SSH alias in the owner's `~/.ssh/config` for `deploy` on the VPS with the deploy key; `deploy.sh` run on its own falls back to `deploy@api.picplease.app`) and `VERSION_URL` can be overridden.

Rollback: `npm run deploy -- rollback` (the release before the current one) or `npm run deploy -- rollback <release>`.

`index.html` is served with `no-cache` and the hashed bundles for a year, so a deploy reaches new visitors at once and a page already open keeps working.

## What is served

| Path | Answer |
|---|---|
| `/` (exactly) | 302 to `/ask` (not cached by browsers, so a landing page can replace it) |
| `/s/<anything>` | `index.html`, `no-cache` (helper flow) |
| `/ask` (exactly; a query string is fine, `/ask/` is 404) | `index.html`, `no-cache` (traveler flow) |
| `/<name>-<8-character hash>.js` or `.css` at the top level | Angular's hashed bundles, cached a year, immutable. Matched by a regex location: a bundle with another hash length, or a file in a subfolder such as `media/`, would be 404 |
| `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` | `application/json`, cached an hour, no redirect |
| `/manifest.webmanifest` | `application/manifest+json`, cached an hour: `related_applications` names the Play app, so Chrome can tell `/ask` whether it is installed ("Open the app") |
| `/favicon.svg` | the tab icon (the pin logo without its shadow), `image/svg+xml`, cached a day |
| `/version.json` | the live commit, `no-store` |
| anything else, including `/index.html` and `3rdpartylicenses.txt` | 404 |

Text, CSS, JavaScript, JSON and SVG answers are gzipped (`gzip on` in the server block).

Every answer carries the headers from hosting.md: HSTS, CSP (`default-src 'none'`; scripts and styles from the page itself, images from the page, `data:` and `blob:`; `base-uri 'self'` for Angular's `<base href="/">`; `manifest-src 'self'`; `connect-src` only the API, its WebSocket and the R2 endpoint; no framing), `Permissions-Policy: camera=(self)` (microphone, location and payment off), `Referrer-Policy: no-referrer`, `nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`.

Checked in W7 (2026-11-19) with the config in an `nginx:stable` container: `nginx -t` passes, every row above answers as listed, and a build loaded in headless Chrome runs under the CSP and renders its screens (a claim to an address outside `connect-src` is blocked).

Checked again for the Angular build (2026-12-27) the same way: `nginx -t` passes and every row above answers as listed, with the headers on every answer, 404s included. Not yet loaded in a browser under the CSP.

## App link files

- `apple-app-site-association`: `/s/*` opens `44NBW3DS2Q.app.picplease`. iOS only uses it once the app has the Associated Domains entitlement `applinks:picplease.app` and handles the link (mobile milestone 7, "Shell and links": deep links, docs/mobile/shell.md). Apple fetches it through its CDN: `https://app-site-association.cdn-apple.com/a/v1/picplease.app` shows what Apple sees.
- `assetlinks.json`: `[]` until the Android signing fingerprints exist (docs/open-items.md). With an empty list, Android opens links in the browser, which shows this page.

## Real-device check (owner, after the first deploy)

On an iPhone (Safari) and an Android phone (Chrome). Two phones: one is the traveler, the other helps.

Helper (traveler session from the app or from `/ask` on the other phone):
1. Scan the QR with the phone's camera. The page opens on "Opening…", and the address bar no longer shows the part after `#`.
2. Open camera: the phone's camera app opens. Take a photo and use it: it appears in the grid and reaches the traveler, upright, with no location in its details.
3. Take 6 photos quickly: while 5 are sending, Take another is off with "5 photos are sending. You can take another in a moment."; all 6 arrive.
4. Pick an old photo from the gallery instead (where the camera app allows it): "Take a new photo", nothing is sent.
5. Switch to another app for under 30 s and come back: still on the grid. Over 30 s: the page wraps up and shows "All sent!"; the traveler sees the summary.
6. New session. Close the tab while photos send: within about 30 s the traveler's session finishes.
7. Airplane mode: the offline banner shows and photos wait in the grid; back online they send.
8. Finish with photos still sending: "Photos still sending", then "All sent!".
9. The traveler stops: "The session has ended".
10. Reload on the grid: the grid comes back without a new claim. Scan a used or old code: "Someone else is already helping" or "This code doesn't work".

Traveler (`/ask`; the other phone helps on the web page, then in the app):
11. Ask someone nearby: the QR shows with the countdown and the screen stays on. Let it run out: "Nobody scanned", Try again makes a fresh code.
12. ✕ on the QR, then Cancel QR code: back home; scanning that code now says it doesn't work.
13. The helper scans: "Connected!", then photos arrive in the grid. Save all (iPhone: Save Images in the share sheet; Android: share or download): the photos are in Photos or the gallery; cancel the share once and see Not saved yet.
14. Reload while receiving: the session comes back, and photos not saved download again (none twice).
15. ✕ while the helper is uploading: "Photos are still arriving"; Stop session: the helper sees "The session has ended", and the summary shows how many were saved.
16. Leave with photos not saved: the browser asks "Leave page?".
17. With the app installed: on Android (after slice N2), Home shows "Open the app" and it opens the app; on iPhone (with `appStoreAppId` set), the Smart App Banner shows Open. If the banner does not show, Safari ignores the tag added by script: it then has to come from Nginx on `/ask`. A code scanned with the app installed opens the app.

Record the results (device, OS and browser versions) in docs/PROGRESS.md.
