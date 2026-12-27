# Web: deploy and real-device check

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
4. R2 CORS on `picplease-photos-prod` (owner, done 2026-11-19): `AllowedOrigins` `https://picplease.app`, `AllowedMethods` `PUT`, `AllowedHeaders` `content-type`, `MaxAgeSeconds` 3600. Uploads send only `content-type`, the one header the API signs. To try the page on a computer against the dev bucket, add `http://localhost:5173` to the dev bucket's rule only (and set the local API's `WEB_ORIGIN` to it).

The first `npm run deploy` then installs the first release.

## Each deploy (owner's machine, from `web/`)

```
npm run deploy
```

Needs Node 24, SSH access as `deploy`, a clean committed tree, and no `.env.local` or `.env.production.local` (they would override the production values in `.env.production`). Steps: lint, test, build (with the size and dist checks), write `dist/browser/version.json` with the commit, check the bundles point at `https://api.picplease.app`, rsync the release, switch `current`, prune, then poll `https://picplease.app/version.json` until it shows the commit. `DEPLOY_HOST` (default `deploy@api.picplease.app`) and `VERSION_URL` can be overridden.

Rollback: `npm run deploy -- rollback` (the release before the current one) or `npm run deploy -- rollback <release>`.

`index.html` is served with `no-cache` and the hashed bundles for a year, so a deploy reaches new visitors at once and a page already open keeps working.

## What is served

| Path | Answer |
|---|---|
| `/s/<anything>` | `index.html`, `no-cache` (helper flow) |
| `/ask` (exactly; a query string is fine, `/ask/` is 404) | `index.html`, `no-cache` (traveler flow) |
| `/<name>-<8-character hash>.js` or `.css` at the top level | Angular's hashed bundles, cached a year, immutable. Matched by a regex location: a bundle with another hash length, or a file in a subfolder such as `media/`, would be 404 |
| `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` | `application/json`, cached an hour, no redirect |
| `/manifest.webmanifest` | `application/manifest+json`, cached an hour: `related_applications` names the Play app, so Chrome can tell `/ask` whether it is installed ("Open the app") |
| `/version.json` | the live commit, `no-store` |
| anything else, including `/`, `/index.html` and `3rdpartylicenses.txt` | 404 (there is no landing page yet) |

Text, CSS, JavaScript, JSON and SVG answers are gzipped (`gzip on` in the server block).

Every answer carries the headers from hosting.md: HSTS, CSP (`default-src 'none'`; scripts and styles from the page itself, images from the page, `data:` and `blob:`; `base-uri 'self'` for Angular's `<base href="/">`; `manifest-src 'self'`; `connect-src` only the API, its WebSocket and the R2 endpoint; no framing), `Permissions-Policy: camera=(self)` (microphone, location and payment off), `Referrer-Policy: no-referrer`, `nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`.

Checked in W7 (2026-11-19) with the config in an `nginx:stable` container: `nginx -t` passes, every row above answers as listed, and a build loaded in headless Chrome runs under the CSP and renders its screens (a claim to an address outside `connect-src` is blocked).

Checked again for the Angular build (2026-12-27) the same way: `nginx -t` passes and every row above answers as listed, with the headers on every answer, 404s included. Not yet loaded in a browser under the CSP.

## App link files

- `apple-app-site-association`: `/s/*` opens `44NBW3DS2Q.app.picplease`. iOS only uses it once the app has the Associated Domains entitlement `applinks:picplease.app` and handles the link (mobile milestone 7, "Shell and links": deep links, docs/mobile/shell.md). Apple fetches it through its CDN: `https://app-site-association.cdn-apple.com/a/v1/picplease.app` shows what Apple sees.
- `assetlinks.json`: `[]` until the Android signing fingerprints exist (docs/open-items.md). With an empty list, Android opens links in the browser, which shows this page.

## Real-device check (owner, after the first deploy)

On an iPhone (Safari) and an Android phone (Chrome), with a traveler session from the iOS app on another phone:

1. Scan the QR with the phone's camera. The page opens, and the address bar no longer shows the part after `#`.
2. "Allow camera": the system prompt shows, and the rear camera opens.
3. Shoot 6 photos quickly: the 6th tap shows "All 5 sending, one second…", and the shutter comes back by itself. All 6 arrive in the traveler's camera roll, upright, with no location in their details.
4. Switch to another app for under 30 s and come back: still shooting, and the camera works again.
5. Switch away for over 30 s: on return the page shows the wrap-up and thanks. The traveler's app shows the summary.
6. New session. Close the tab while shooting: within about 30 s the traveler's session finishes (summary on the traveler's phone). If it only finishes after about 2 minutes, the keepalive finish did not arrive (most likely its CORS preflight). Note the browser and version: the fallback is a text/plain body, which needs a backend change.
7. Lock the screen while photos are sending, then unlock: the page carries on or wraps up as in steps 4 and 5.
8. The traveler taps Stop: the page shows "Session ended. Thanks for your help!".
9. Airplane mode while shooting: the banner shows and the shutter is blocked. Back online: the shutter works.
10. Deny the camera, or block it in site settings: the no-camera screen shows the denied text.
11. Reload during shooting: the page comes back to "Allow camera" without a new claim.
12. Scan an old or used code: "This code was already used" or "This code isn't valid anymore".
13. Tap Finish with photos still sending: "Sending photo, please keep this open.", then "Thanks for helping!".

Record the results (device, OS and browser versions) in docs/PROGRESS.md.
