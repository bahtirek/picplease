# Web: hosting rules

- Build output (`web/dist/browser`) copied to the VPS web root for picplease.app; Nginx serves it with TLS (Let's Encrypt). .app domains are HTTPS-only.
- `/s/*` and exactly `/ask` serve `index.html` with `no-cache`; `main.ts` picks the flow. `/` redirects to `/ask` (302, until there is a landing page). No router, so no catch-all: `/ask/` and other paths answer 404.
- Angular's hashed bundles (`main-*.js`, `chunk-*.js`, `styles-*.css`, at the top level) are cached a year, immutable.
- `/.well-known/` files served with `Content-Type: application/json`, no redirects; exact locations so Certbot's ACME challenge is untouched. `/manifest.webmanifest` as `application/manifest+json`. `/favicon.svg` (the tab icon) cached a day.
- Headers on every answer: HSTS, `Permissions-Policy: camera=(self)`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, and a CSP: `default-src 'none'`, scripts and styles from `'self'` only, images from `'self'`, `data:` (the QR) and `blob:` (thumbnails and received photos), `manifest-src 'self'`, `base-uri 'self'` (Angular's `<base href="/">`), `connect-src` only https://api.picplease.app, wss://api.picplease.app and the R2 endpoint.
- The build's dist check enforces the CSP side: no inline scripts or styles and no other origins in `index.html`, valid link files, the tab icon linked and present, and the manifest naming the Play app.
- Never log request paths with fragments (fragments are not sent anyway); do not add analytics.
- R2 CORS from `https://picplease.app`: PUT with `content-type` (the helper's uploads; prod bucket done 2026-11-19) and GET (the traveler's downloads; dev and prod buckets done 2026-12-27).
- Files and runbook: web/deploy/ and docs/web/deploy.md.
