# web/ (helper page at /s/, traveler page at /ask)

Read docs/web/plan.md first (the move to Angular, slices A1 to A6). web/ was created with `ng new` (Angular CLI 22.3.2) on 2026-12-24; the page before it is in web-old/, kept as the source to port from (A2 to A5). The other docs/web files (overview, modules, flow-and-states, hosting, api-usage, tests, deploy) describe the Angular page with both flows; read them only when the slice names them.

## Rules
- Angular (standalone components, zoneless, signals, no router), strict TypeScript, SCSS, Vitest (happy-dom) through `ng test`, ESLint (angular-eslint), Prettier.
- Approved dependencies: the list in docs/web/plan.md (owner decision 1) plus `@angular/compiler-cli` (owner 2026-12-24). Ask before adding anything else.
- `src/main.ts` picks the flow from the path (`src/route.ts`, with `src/helper/linkParser.ts`); each flow is its own lazy chunk (`src/helper/`, `src/traveler/`). Never import one flow from the other or from `main.ts` statically.
- Styles only in the global SCSS under `src/styles/`: no component `styles` or `styleUrls`, critical CSS inlining stays off (CSP `style-src 'self'`).
- Gzip JS plus CSS stays under 80 KB per flow (start-up files, global CSS and the flow's chunks).
- Helper photos come from the phone's camera app (file input with `capture`); photos older than about 60 s are rejected as gallery picks (docs/web/plan.md, decision 9).
- Fonts: system font stack only. No inline styles, not even in SVGs (classes in global SCSS).
- Tokens in sessionStorage only, never in a URL. Never log tokens or secrets. Remove the secret from the address bar before the helper flow loads.
- Only wording from docs/mobile/ui-wording.md, kept in `src/text.ts` (the helper and traveler rows are the design's texts, decisions 13, 22 and 23).
- Modules: `src/core/` (shared, no Angular; `wakeLock.ts` keeps the screen on, `device.ts` tells iPhone and iPad) and `src/helper/` (plain TypeScript modules; components in `src/helper/screens/`, reaching state and actions only through `screens/context.ts`); layout in docs/web/modules.md, states in docs/web/flow-and-states.md. `src/traveler/` (A3 on): `tokenStore`, `photoLedger`, `realtime`, `requesterStore` (states in docs/web/plan.md "Traveler flow"); the photo work is `receiver.ts` (`PhotoReceiver`, the store's `Receiver`; `photoSaver.ts` shares or downloads, `download.ts` fetches and checks the bytes); components in `src/traveler/screens/` (`receivingScreen` from the claim to the summary) reach state and actions only through `screens/context.ts`, wired in `travelerFlow.ts`. Components both flows use (`Icon`, `Brand`) live in `src/ui/`.
- Theme: mint fixed in index.html (decision 14), colours only from the `--pp-*` variables in `src/styles/_themes.scss`; illustration colours as `f-*` / `s-*` classes.
- Config comes from `src/environments/` (`environment.ts` production, `environment.development.ts` for `ng serve`). Values are public.
- Never push. Commit at the end of every slice (owner decision 2026-11-19).

## Commands
Run from web/ with Node 24 (`.nvmrc`; npm refuses other versions).
- `npm install` — install dependencies
- `npm run dev` — `ng serve` on http://localhost:5173 with the development environment (API on localhost:3000)
- `npm run build` — production build to web/dist/browser (stats in dist/browser-stats.json), then the size check (fails over 80 KB gzip for either flow) and the dist check
- `npm run check:size` — size check alone on web/dist
- `npm run check:dist` — dist/browser fits the CSP (no inline scripts or styles, no other origins) and has valid app link files
- `npm test` — all tests: `npm run test:app` (`ng test`, everything under src/) then `npm run test:scripts` (Vitest, scripts/)
- `npm run test:app -- --include src/route.test.ts` — one test file under src/
- `npm run lint` / `npm run format` / `npm run format:check`
- `npm run deploy` — owner only; do not run until slice A6 moves it to dist/browser (docs/web/deploy.md)
