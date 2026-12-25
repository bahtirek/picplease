# web-old/ (reference copy, do not change)

The page as it was at slice A1 (owner decision 2026-12-24: the Angular project was restarted from `ng new` in web/). Slices A2 to A5 port code from here into web/. Do not build, test or deploy from here.


Read docs/web/plan.md first (the move to Angular, slices A1 to A6). Until A6 is done, the other docs/web files describe the helper page as it was before Angular; read them only when the slice names them.

## Rules
- Angular (standalone components, zoneless, signals, no router), strict TypeScript, SCSS, Vitest (happy-dom) through `ng test`, ESLint (angular-eslint), Prettier.
- Approved dependencies: the list in docs/web/plan.md (owner decision 1) plus `@angular/compiler-cli` (owner 2026-12-24). Ask before adding anything else.
- `src/main.ts` picks the flow from the path (`src/route.ts`); each flow is its own lazy chunk (`src/helper/`, `src/traveler/`). Never import one flow from the other or from `main.ts` statically.
- Styles only in the global SCSS under `src/styles/`: no component `styles` or `styleUrls`, critical CSS inlining stays off (CSP `style-src 'self'`).
- Gzip JS plus CSS stays under 80 KB per flow (start-up files, global CSS and the flow's chunks).
- Camera stream only: no file inputs, no gallery.
- Tokens in sessionStorage only, never in a URL. Never log tokens or secrets. Remove the secret from the address bar before the helper flow loads.
- Only wording from docs/mobile/ui-wording.md, kept in one text file (`src/screens/text.ts` until A2 moves it to `src/text.ts`).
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
