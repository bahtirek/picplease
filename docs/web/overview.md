# Web: overview

Status: Angular page with both flows, slices A1 to A6 (docs/web/plan.md, now history: the decisions are kept there). The deploy and the real-device check of both flows are pending (docs/web/deploy.md). Values marked (proposed) can still change.

## Purpose
picplease.app runs both flows in the phone's browser, with no app needed:
- **Helper** at `https://picplease.app/s/<sessionId>#<secret>`, reached by scanning the traveler's code. The helper takes photos with the phone's own camera app, and each one uploads straight to R2. The traveler receives them. The page never offers the gallery: a photo more than about 60 s old is refused (plan.md decision 9).
- **Traveler** at `https://picplease.app/ask`, open to everyone: create a session, show the code, receive the photos, save them to the phone.

If the native app is installed, it opens instead. Helper: the app claims `/s/*`, so scanning opens it. Traveler: the iPhone's Smart App Banner on `/ask` (once the App Store id is set), and on Android "Open the app" when Chrome reports the app installed (it needs the website declared in the app, slice N2). Details in flow-and-states.md.

## Stack
- Angular 22 (standalone components, zoneless, signals, no router), strict TypeScript, global SCSS only, Vitest with happy-dom through `ng test`, ESLint (angular-eslint) and Prettier. Approved dependencies: plan.md decision 1; ask before adding any other.
- One app, two lazy chunks: `main.ts` picks the flow from the path, so the helper's phone never downloads traveler code and the other way round.
- Size budget: 80 KB gzip JS plus CSS per flow (start-up files, global CSS and the flow's chunks), checked by the build.
- Static files served by Nginx at picplease.app (hosting.md, deploy.md). Talks to `https://api.picplease.app` (CORS: only `https://picplease.app`). Photos go directly to and from R2 (R2 CORS allows PUT from `https://picplease.app`; GET, for the traveler's downloads, is still to add on the buckets, deploy.md).
- Config in `web/src/environments/` (public values): API base, WebSocket URL, App Store URL and app id, Play Store URL, Android package (api-usage.md).

## Rules
- The helper's secret in the link fragment is read once, the fragment cleared (`history.replaceState`) before the helper chunk loads, and the secret sent in the claim call.
- Tokens (helper and requester) live in `sessionStorage` only, keyed by session id. Never `localStorage`, never logged, never in a URL.
- Only wording from docs/mobile/ui-wording.md ("Web helper" and "Web traveler" rows, the design's texts), kept in `web/src/text.ts`.
- A wrong secret and an unknown session look identical to the helper.
- The traveler acknowledges a photo only after it was saved (share sheet or download); until then it stays on the server, so a reload loses nothing.
- CSP `script-src 'self'; style-src 'self'`: no inline scripts or styles anywhere, not even in SVGs (classes in global SCSS); system fonts only.
- Helper upload limits (5 in flight, 5 MB, JPEG, 4032 px longest edge, quality 0.8) come from the claim response; do not hard-code beyond the defaults.

## Owner decisions
- 2026-11-19: ESLint and Prettier; commit at the end of every web slice; the secret goes in the link fragment so it never reaches a server, a log or a Referer.
- Leaving the helper page: finish with a JSON body `{ "token": "...", "graceSeconds": 30 }`, `fetch` with `keepalive`, `sendBeacon` with a JSON Blob as the fallback (W6).
- 2026-12-24 to 2026-12-26: Angular for both flows, the traveler at `/ask`, the new design with one theme (Mint, light only), the phone's camera app for the helper, native `<dialog>` for sheets, the design's texts. The numbered list is in plan.md.
