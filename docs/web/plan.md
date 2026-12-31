# Web: plan for Angular, the traveler flow and /ask

Status: plan, owner-approved 2026-12-24. A1 done 2026-12-24 (scaffold, placeholder flows; the built page is not deployable until A2 and A6). A2a done 2026-12-25 (helper modules). A2b done 2026-12-25 (helper screens, theme, wording). A3 done 2026-12-26 (traveler core). A4 done 2026-12-26 (traveler screens up to the claim). A5a done 2026-12-26 (receiver modules). A5b done 2026-12-26 (receiving screens). Owner decision 2026-12-24: the old web/ was renamed to web-old/ and web/ was created fresh with `ng new`, then the A1 setup was added back; slices A2 to A5 port code from web-old/ instead of moving it inside web/. When web-old/ is removed is still open (proposed: after A6). Until a slice below is done, the other docs/web files describe the page as it is today (plain DOM helper page). Each slice updates the docs it changes. Values marked (proposed) can still change; ask before deciding them.

## Goal
picplease.app runs both flows in the browser, with no app needed:
- **Traveler** (requester) at `https://picplease.app/ask`: open to everyone. Shows the code, receives the photos, saves them.
- **Helper** at `https://picplease.app/s/<sessionId>#<secret>`: reached by scanning the code. The same flow as today.
- If the native app is installed, the app opens instead, for both flows (see "Opening the native app").

## Owner decisions (2026-12-24)
1. **Angular for both flows.** It replaces the plain DOM page. The rules "plain DOM" and "no runtime dependencies" in web/CLAUDE.md go away in slice A1. Approved dependencies: `@angular/core`, `@angular/common`, `@angular/compiler`, `@angular/platform-browser`, `@angular/build`, `@angular/cli`, `@angular/compiler-cli` (added 2026-12-24: required by `@angular/build`), `rxjs`, `tslib`, `sass`, `angular-eslint`. Ask before adding anything else. The Angular Router is not used (see "One app, two flows").
2. **Size budget: 80 KB gzip JS plus CSS per flow** (was 40 KB for the whole page). Per flow means what one phone downloads to run its flow: the shared start-up files, the global CSS and that flow's own chunks.
3. **Ack after saving.** The traveler's page acknowledges a photo only after the traveler saved it (the share sheet or the download succeeded). Until then the photo stays on the server, so a reload loses nothing. The 48 hour deletion still applies.
4. **Styles: SCSS in global stylesheets only.** No component `styles` or `styleUrls`, and critical-CSS inlining off, so the CSP stays `style-src 'self'` and the dist check keeps passing.
5. **If the native app is installed, open it**, for the traveler and the helper.
6. **Traveler path is `/ask`** for the web page and for the open-the-app link.
7. **Wording:** Claude drafts the traveler web rows; the owner approves them (proposed rows in docs/mobile/ui-wording.md).
8. **New design for both flows** (owner, 2026-12-24): the owner provides a new theme and new screen layouts for the helper and the traveler. A2 builds the helper screens from it (not today's markup and style.css) and puts the shared theme in `styles/base.scss`; A4 and A5 use the same theme. Any changed text goes into ui-wording.md with owner approval. The helper is still built first (A2 before A3 to A5).
9. **Helper uses the phone's own camera app** (owner, 2026-12-25; replaces the camera-stream-only rule for the web page): a file input with `accept="image/*"` and `capture="environment"` opens the native camera, so zoom, flash, lens switching and tap to focus come free. Photos must come from the camera: a photo whose timestamp is more than about 60 s old is rejected as a gallery pick. The timestamp is the photo's EXIF capture time when present, else `File.lastModified` (proposed, A2); a photo with no time at all is accepted (owner, 2026-12-25). The native apps are unchanged.
10. **System fonts** (owner, 2026-12-25): no Google Fonts and no font files; the design's Bricolage Grotesque and Inter fall back to the system font stack.
11. **No inline styles from the design** (owner, 2026-12-25): the handoff's `style="…"` attributes, including `fill: var(--pp-art-NN)` in the SVGs, become classes in global SCSS, so the CSP stays `style-src 'self'`.
12. **Modals with native `<dialog>`** (owner, 2026-12-25): no `@angular/cdk`.
13. **Design wording** (owner, 2026-12-25): the design's texts differ from ui-wording.md because of the native camera; they replace the helper rows in ui-wording.md in A2.
14. **One theme: Mint** (owner, 2026-12-25): `data-theme="mint"` fixed in index.html, no theme picker; the other themes stay in themes.css.
15. **No dark mode** (owner, 2026-12-25): the page is light only, as the design's themes are.
16. **Helper states from the design** (owner, 2026-12-25): offline keeps Take another on and queues photos in IndexedDB until confirmed (deleted once confirmed, at Finish, and when a new session starts); Upload failed has Retry (a new upload URL per failed photo); Take another is disabled while 5 photos are sending; No connection at start has Try again; Opening shows while the claim runs; Finish with failed photos says how many did not send; Try PicPlease links to `/ask`. Photo size stays 4032 px at JPEG 0.8 (0.5, 0.35 over 5 MB).
17. **The camera app hiding the page is not leaving** (owner, 2026-12-25): from the Open camera / Take another tap until the camera app returns a photo or is cancelled (or 3 s after the page is visible again with neither), hiding sends no grace finish and the 2 minute idle timer waits. Any other hide still sends the 30 s grace finish. The server's 2 minute idle finish is the backstop if the tab is closed while the camera is open.
18. **Finish anyway** (owner, 2026-12-25): calls finish at once (no grace) and drops the photos with no upload URL yet (waiting or failed); the photos with a URL keep sending while the grid shows "Keep this page open…" with no buttons (`wrappingUp`), then All sent. If the last photo sends while the Photos still sending sheet is open, the page finishes and goes to All sent.
19. **A2 in two parts** (owner, 2026-12-25): A2a the helper modules and tests (no UI), A2b the components, SCSS theme and wording. One commit each.
20. **Helper texts not in the design** (owner approved 2026-12-25; A2b puts them in ui-wording.md): Session ended "1 photo reached their phone." / "N photos reached their phone." (line left out with none); Finish with failed photos: title "Some photos didn't send", body "1 photo didn't send. If you finish now, it won't be sent." (N photos for more), buttons "Retry" and "Finish anyway"; tile labels "Photo N, sent" / "sending" / "waiting" / "didn't send"; offline chip "N waiting". Privacy link hidden until a privacy policy URL exists; "After each shot, tap “Use Photo”" on iPhone only.
21. **Reload on the QR screen shows the QR again** (owner, 2026-12-26): the QR image and its expiry stay in sessionStorage with the requester token until someone scans (the QR carries the helper secret, so it gets the token's care); the apps instead revoke. A pending session with no stored QR is revoked.
22. **Traveler screens from the design** (owner, 2026-12-26): the design's traveler texts replace the web traveler rows in ui-wording.md (as decision 13 for the helper), with "Too many tries. Wait a minute and try again." kept for a rate-limited create. ✕ on the QR opens the "Cancel this QR code?" sheet; only "Cancel QR code" revokes. Home has the How it works steps and the Get the app card; the QR shows "Reconnecting…" while the socket is down; the QR tips (brightness, first person) are left out. After the claim the Connected screen shows (no Save or Done until A5). The design's Returning visitor state is not built (no photos are kept between visits).
23. **Receiving from the design** (owner, 2026-12-26): A5 in two parts, A5a the receiver modules and tests (no UI), A5b the screens and wording, one commit each. The Stop sheet is the design's: "Photos are still arriving" (with the arriving progress box) while the helper uploads or with no answer in 3 s, else "Stop the session?" (a body for 0 photos received to draft), both with a red "Stop session"; no sheet once the helper has finished and nothing uploads (Done stops at once). This replaces the apps' texts A, B and C on the web page. ✕ and Done on Receiving both open the Stop sheet and are hidden after Stop (owner 2026-12-28: no ✕ on Receiving, and Done is also hidden once the helper finished); "Ask for more" shows only on the summary (Done, then a fresh code). The design's receiving and summary texts replace the proposed web traveler rows; Claude drafts the missing rows (1 photo, 0 photos, the hint where Save downloads, Save on one photo) in ui-wording.md for owner approval; the browser's "Leave page?" prompt shows while a photo is not saved.
Design handoff: designs/README.md (screens, themes.css, tokens.css, screenshots).

## One app, two flows
One Angular app (standalone components, zoneless, signals), no router. `main.ts` decides the flow from the address before anything else runs:
- `/s/<id>#<secret>`: read the id and the secret, clear the fragment with `history.replaceState` (as `linkParser.ts` does today), then load the helper flow with a dynamic `import()`.
- `/ask`: load the traveler flow with a dynamic `import()`.
- anything else: not served (Nginx answers 404, as today).

Each flow is its own lazy chunk, so the helper's phone never downloads traveler code and the other way round. The size check (`scripts/check-size.mjs`) changes to measure each flow: the initial files plus the flow's chunk and everything that chunk imports, read from the Angular build's stats file, against 80 KB gzip.

Two separate Angular apps were considered and dropped: the saving is small (Angular's core is the bulk and both would carry it), and it would mean two projects, a shared library and two builds.

## Layout (web/src/)
| Folder | What |
|---|---|
| `main.ts` | Picks the flow from the path, reads and clears the secret, lazy-loads the flow |
| `core/` | Plain TypeScript, no Angular: `api.ts` (helper and requester calls, `ApiError`), `config.ts`, `realtime.ts` (generic socket: first-message auth, close codes, reconnect with jitter), `wakeLock.ts`, `appLinks.ts` (open-the-app checks) |
| `helper/` | Today's modules moved as they are: `linkParser`, `tokenStore`, `camera`, `compressor`, `uploader`, `lifecycle`, `flow`, `startup`; `state.ts` becomes a signals store; `screens/` become standalone components with the same states and wording |
| `traveler/` | New: `requesterStore`, `receiver`, `photoLedger`, `photoSaver`, `tokenStore`, `realtime` (requester messages), components |
| `styles/` | Global SCSS: `base.scss`, `helper.scss`, `traveler.scss` |
| `text.ts` | Every string, from docs/mobile/ui-wording.md |

Modules keep their current tests. Rules that stay: tokens in sessionStorage only and never logged, wording only from ui-wording.md, a wrong secret and an unknown session look the same.

Config: the `VITE_*` variables become Angular environment files (`environment.ts` for production, `environment.development.ts` for local), same four values: API base, WebSocket URL, App Store URL, Play Store URL. Two more for the traveler: the App Store app id (Smart App Banner) and the Android package `app.picplease`.

## Traveler flow
The same states as the mobile requester (docs/mobile/requester.md), with web differences noted.

| State | When | Shows |
|---|---|---|
| opening | `/ask` opened, the stored session is being checked (A3) | Nothing to tap yet |
| home | `/ask` opened, no session in this tab | "Ask someone nearby"; on Android with the app installed, "Open the app" |
| creating | Button tapped, `POST /sessions` in flight | Spinner; failure shows the create-failed texts |
| showingQR | Session created | The QR (`qrPngBase64` as a `data:` image), "Ask them to scan this code", countdown, Cancel; screen kept on (Wake Lock) |
| nobodyScanned | `session.expired`, or countdown at zero plus a status check | "Nobody scanned", Try again (a fresh session) |
| claimed | `session.claimed` | "They're taking your photos…", Stop |
| receiving | First photo downloaded | Photo grid, Save, Stop; "Photos aren't saved until you tap Save." (proposed) |
| stopping / stopped | Stop confirmed | Receiving with Stop hidden, count still updating |
| summary | `window.closed`, or a snapshot or status in `closed` | "N photos received", Done |

- **Cancel on the QR screen** calls revoke. **Stop** calls stop, never revoke; the Stop sheet texts A, B and C come from the `uploading` count of `GET /sessions/:id/photos` (no answer within 3 s counts as uploading) and the number saved in this session. An unanswered stop is retried with the realtime backoff while the page is open and again after a reload.
- **One photo**, one at a time: ledger check, `GET /photos/:id/download`, `fetch` the signed URL into a Blob, check it decodes (`createImageBitmap`), show it in the grid as "not saved yet". The Blob stays in memory only.
- **Save**: one "Save" for all unsaved photos (and per photo). With `navigator.canShare({ files })` the page opens the share sheet with the photos as JPEG files (iPhone: "Save Images" puts them in Photos). Otherwise it downloads each one with an `<a download>` link. When the share resolves (not on `AbortError`) or the download starts: mark saved in the ledger, `POST /photos/:id/ack`, mark acknowledged. A failed ack retries and never saves twice.
- **Delivery window**: the server closes it when every uploaded photo is acknowledged and the helper can send no more. Because the ack waits for Save, the summary comes only after everything is saved.
- **Ledger and token**: the requester token and the current session id in sessionStorage (`picplease.requester.current`, `picplease.requester.<id>`, which also holds the QR until someone scans, decision 21, and a stop not answered yet); the ledger (`picplease.ledger.<id>`) keeps photo ids and their saved/acknowledged status only, no image bytes. After a reload the page restores the session, and photos not acknowledged are downloaded again (they are still pending on the server).
- **Leaving with unsaved photos**: the browser's own "Leave page?" prompt (`beforeunload`) while any photo is not saved (proposed). Closing the tab ends the traveler's part: sessionStorage is gone, and the photos are deleted after 48 hours.
- **Background**: no push on the web (the device endpoint takes `ios` or `android` only, and iPhone web push needs an installed web app), so the page is not registered. The socket stays open while hidden; when it drops, it reconnects on return, and the snapshot plus `GET /sessions/:id/photos` bring the photos sent meanwhile.
- **Realtime messages**: `snapshot` (with `pendingPhotos`), `session.claimed`, `photo.ready`, `session.expired`, `session.finished` (the helper is done; the window stays open until the photos are saved), `window.closed`; close 4401 or 4410 means the session is gone.

## Opening the native app
- **Helper**: already works. The app claims `/s/*`, so scanning the code with the phone's camera opens the app when installed, and the web page otherwise.
- **Traveler, iPhone**: a typed address or a link inside picplease.app never opens the app, so the `/ask` page carries Apple's Smart App Banner (`<meta name="apple-itunes-app" content="app-id=…, app-argument=https://picplease.app/ask">`). With the app installed it shows "Open". A link to `/ask` from another app or site opens the app directly once the app claims `/ask`.
- **Traveler, Android**: the page asks Chrome `navigator.getInstalledRelatedApps()`. If the app is installed, it shows "Open the app", an `intent://picplease.app/ask#Intent;scheme=https;package=app.picplease;end` link. Needs a web app manifest listing `related_applications` (`play`, `app.picplease`), `manifest-src 'self'` in the CSP, and the website declared in the Android app (`asset_statements`).
- **The apps**: a link to `/ask` starts asking at once (as the "Ask someone nearby" button). Already in a session: the existing "You're already in a session…" alert.
- **Order matters**: `/ask` goes into `apple-app-site-association` only after an iOS build that handles `/ask` is the one people have. An older app would open on `/ask` and not know what to do.

## Desktop browsers (proposed, 2026-12-31; not built)
The owner's idea: stop people asking for or giving help from a desktop browser. To build after the current testing is done.
- **Where**: `startApp` in `src/route.ts`, before either flow chunk loads. A desktop visitor to `/ask` or `/s/…` sees one "use your phone" screen and never downloads flow code. For a session link the secret is still read and removed from the address bar first, as today.
- **Detection**: `isPhoneOrTablet(nav, matchMedia)` next to `isAppleMobile` in `src/core/device.ts`. A phone or tablet if any of these is true: `navigator.userAgentData?.mobile === true` (Chrome, Edge); the user agent says `Android`, `iPhone`, `iPad`, `iPod` or `Mobile`; `isAppleMobile(nav)` (iPadOS reports a Mac); `matchMedia('(pointer: coarse)')` matches (primary pointer only, so touchscreen laptops still count as desktops). Anything else is a desktop. Plain TypeScript, unit tested with fake user agents.
- **Limits**: a guard against mistakes, not security. Anyone can change their user agent, and a backend check would not stop them either. For the helper the real protection stays the camera rule (photos older than about 60 s are rejected, decision 9). A desktop ignores `capture` and opens a file picker. Helpers reach the page by scanning a code, so a desktop helper only happens if someone copies the link. The common case is a traveler opening `/ask` on a laptop.
- **Backend**: no change (proposed). Rejecting desktop user agents adds no real protection and would break the `delivery:check` scripted client.
- **Slice**: the detection function and its tests, the gate in `startApp` with a route test, the screen's wording in docs/mobile/ui-wording.md and `src/text.ts`, a PROGRESS entry. The screen's markup must stay outside both flow chunks and within the size budget.

Questions for the owner before building:
1. Block both flows, or only `/ask`? Proposed: both.
2. Wording (plain, no "link"). Drafts: `/ask` "PicPlease works on your phone. Open picplease.app/ask on your phone's browser."; a helper link "Scan the code with your phone's camera."
3. Should the `/ask` screen also show a QR code of the address?
4. Keep the backend unchanged? Proposed: yes.

## Hosting and backend changes
- Nginx: `location = /ask { try_files /index.html =404; }`, `no-cache`, headers snippet included. `/` stays 404.
- CSP: `img-src 'self' data: blob:` (photo grid), `manifest-src 'self'`. `connect-src` already has the API, its WebSocket and R2.
- R2 CORS: add `GET` from `https://picplease.app` on the dev and prod buckets (the page reads photo bytes to share them). Owner does the prod bucket (dev and prod done 2026-12-27).
- Backend: no change. `POST /sessions` is open and rate limited (10 per minute per IP); a public page makes creating sessions easier for bots, to watch after launch.
- Deploy: `web/deploy/deploy.sh` uploads `dist/browser` instead of `dist`.

## Slices
One slice per fresh Claude Code session. Plan first, then edit. Run the area's tests, update docs/PROGRESS.md, commit.

| Slice | Goal | Docs to read |
|---|---|---|
| A1 | Angular scaffold in web/: check the latest Angular supports Node 24 and TypeScript 6 (ask if not), zoneless, SCSS, Vitest (happy-dom), ESLint, Prettier, environment files, `main.ts` path switch with two placeholder lazy flows, per-flow size check at 80 KB, dist check passes; web/CLAUDE.md rules and commands updated | plan.md |
| A2a | Helper modules (done 2026-12-25): see "Helper modules (A2a)" below | plan.md, flow-and-states.md, modules.md |
| A2b | Helper screens (done 2026-12-25): components for every state and sheet in designs/ (Opening, intro, grid with its banners and chips, wrappingUp, All sent, code invalid, code used, Can't connect, Session ended; the Photo rejected, Photo can't be read and Photos still sending sheets with native `<dialog>`), the hidden file input, wiring in `helperFlow.ts` (store, ApiClient, TokenStore, IndexedDbPhotoStore, flow, startup, lifecycle, realtime, online and offline events), `src/text.ts` and the helper rows in ui-wording.md (owner approval), the mint theme in `styles/`; update flow-and-states.md and modules.md | plan.md, designs/README.md, docs/mobile/ui-wording.md |
| A2 (as planned) | Helper on Angular: port the modules from web-old/src into `core/` and `helper/` with their tests (`linkParser` is already in `helper/`), screens as components from the owner's new design (decision 8), same states, wording from ui-wording.md, global SCSS with the shared theme; same behaviour as today | plan.md, flow-and-states.md, modules.md |
| A3 | Traveler core (done 2026-12-26): requester API calls, token store, ledger, requester store with the states above, requester realtime, restore after reload | plan.md, docs/mobile/requester.md, api-usage.md |
| A4 | Traveler screens up to the claim (done 2026-12-26): home, creating, QR with countdown and wake lock, Nobody scanned, Cancel (revoke), create-failed texts | plan.md, docs/mobile/ui-wording.md |
| A5a | Receiver modules (done 2026-12-26): see "Receiver modules (A5a)" below; tests 5 to 8 | plan.md, docs/mobile/requester.md |
| A5b | Receiving screens (done 2026-12-26; see "Receiving screens (A5b)" below): grid with Arriving, not saved and saved tiles, Save all and Save on one photo, the Not saved yet state, Reconnecting chip, ✕ and Done with the Stop sheets (decision 23), stopped, summary with Done and Ask for more, leave prompt; wiring in `travelerFlow.ts` (the current `PhotoReceiver` signal, dispose at Done); the traveler rows in ui-wording.md (owner approval) | plan.md, designs/README.md, docs/mobile/ui-wording.md |
| A6 | Hosting: Nginx `/ask`, CSP, web manifest, Smart App Banner, Android "Open the app", deploy script for `dist/browser`; owner adds R2 CORS GET and deploys; real-device check of both flows | plan.md, hosting.md, deploy.md, tests.md |
| N1 | iOS: handle `/ask` in DeepLinkHandler (start asking), Associated Domains unchanged; after release, add `/ask` to `apple-app-site-association` | plan.md, docs/mobile/shell.md |
| N2 | Android: link filter for `/ask`, DeepLinkHandler starts asking, `asset_statements` for the website | plan.md, docs/mobile/shell.md |

After A6, the docs/web files (overview, modules, flow-and-states, hosting, api-usage, tests) describe the Angular page and this file becomes history.

## Helper modules (A2a)
In web/src, plain TypeScript (no components yet):
- `core/api.ts` (moved as it was), `core/realtime.ts` (the generic socket: first-message auth, 4401/4410, backoff reset by a snapshot); `helper/realtime.ts` maps the helper messages onto it.
- `helper/photoTime.ts`: capture time from EXIF DateTimeOriginal (with OffsetTimeOriginal, else local time; DateTime as a fallback), else `File.lastModified`; older than 60 s is a gallery pick; no time at all is accepted.
- `helper/compressor.ts`: `preparePhoto` decodes the file with `createImageBitmap(file, { imageOrientation: 'from-image' })`, encodes the photo as before (4032 px, JPEG 0.8 then 0.5, 0.35 over the size limit) and a 360 px thumbnail for the grid; any failure means the photo cannot be sent. The re-encode still drops EXIF and location.
- `helper/photoStore.ts`: photos not yet confirmed, with their thumbnails, in IndexedDB (`picplease-helper`), memory only if IndexedDB is missing or refuses.
- `helper/uploader.ts`: a queue. Each photo is waiting, sending, sent or failed. At most `maxInFlight` photos hold a slot; offline, new photos wait without limit and a photo already started waits for the connection without using up its retries. A photo still failing after about a minute is failed and keeps its bytes; Retry asks a new URL for each. The photo is encoded before it is queued (the unreadable sheet must show before it enters the grid), so the URL is no longer requested in parallel with the compression.
- `helper/state.ts`: one state object in an Angular signal, with get, set and subscribe for the modules. Screens: opening, intro, shooting, wrappingUp, thanks, codeProblem (used, invalid, unreachable), ended; sheets: photoRejected, photoUnreadable, finishPending; also keepOpen, full, preparing.
- `helper/flow.ts`, `helper/startup.ts` (claim, Try again with the same secret, reload restores the token, the waiting photos and the sent count), `helper/lifecycle.ts` (decision 17, `beforeunload` while photos are not sent, Keep this open when the helper comes back with photos not sent), `helper/tokenStore.ts` (adds the sent count, `picplease.sent.<id>`; the intro flag is gone: a reload shows the grid when there are photos, else the intro).
- Gone with the camera stream: `camera.ts`, the cameraAccess and noCamera screens, camera pause and reopen. The old `config.ts` is replaced by the environment files.
- Try again after a claim whose answer was lost gets ALREADY_CLAIMED and shows "Someone else is already helping" (the backend cannot tell the two apart).
- The design says a session ended while photos are in flight lets them finish; the backend refuses the helper token once the session is stopped (api-contract.md), so the page aborts them and shows Session ended at once.
- A6 adds `img-src blob:` to the CSP for the grid thumbnails.

## Receiver modules (A5a)
In web/src/traveler/, plain TypeScript (no components yet):
- `receiver.ts`: `PhotoReceiver`, the store's Receiver, one per session. One photo at a time: ledger check (acknowledged: skip; saved: ack only), `downloadUrl`, fetch the bytes, decode check, then shown as `ready` with an object URL; `photoShown` turns claimed into receiving. A failed step retries with the realtime backoff (1, 2, 4, 8 s); after 5 failures in a row, or NOT_FOUND, UNAUTHORIZED, SESSION_GONE or INVALID_REQUEST, the photo leaves the grid and waits for the next listing that names it (snapshot, `photo.ready`, the Stop check). `save(ids?)` hands the shown photos not saved yet to the saver; only `saved` marks them saved in the ledger and queues the acks; `cancelled` and `failed` change nothing but `lastSave` (the Not saved yet state). Acks go one at a time and retry with the backoff without end while the page is open; NOT_FOUND counts as acknowledged; a reload acks the ledger's saved photos without saving them again. `stopCheck()` picks the Stop sheet (decision 23) from `GET /sessions/:id/photos` with a 3 s limit, and fetches the photos it lists. `close()` (window closed) stops the work and writes nothing more; the photos stay for the summary until `dispose()`. State as a signal: photos (`arriving`, `ready`, `saved`), saved count (also those saved before a reload, which have no bytes and are not in the grid), saving, last Save.
- `photoSaver.ts`: the share sheet with JPEG files `PicPlease-YYYYMMDD-HHMM-N.jpg` when `navigator.canShare({ files })`, called before any await so the tap's gesture holds (AbortError: cancelled, other errors: failed); else one hidden `<a download>` per photo (saved once the clicks ran; object URLs revoked after 60 s). `sharesFiles()` tells the screens whether to show the "Save Images" hint.
- `download.ts`: `fetchPhoto` (the signed URL with no credentials, no referrer, no cache, 60 s limit) and `decodes` (`createImageBitmap`).
- `travelerFlow.ts` builds a `PhotoReceiver` per session (disposing the one before) and keeps it in a signal for the A5b screens.

## Receiving screens (A5b)
- `traveler/screens/receivingScreen.ts`: one layout after the claim for claimed, receiving, stopping, stopped and summary (Connected until a photo shows, with Save off). The context gives the current receiver's state (`photos`), `saveMode` and the actions `save`, `checkStop`, `stop`, `done`, `askForMore`; `connectedScreen.ts` is gone.
- Chip order: Reconnecting, then Not saved yet (the last Save cancelled or failed while photos are not saved), then Session stopped, else Still taking photos…. The not-saved badge shows on the tiles only in the Not saved yet state, as in the design.
- Save on one photo: a tap on any shown photo opens the viewer (owner 2026-12-29; label "Open photo N"): the photo full screen, Close (also Esc or a tap beside the photo), a sideways swipe or the arrow keys to the next or previous photo, and "Save photo" while that photo is not saved (the viewer closes once it is saved; a cancelled or failed save keeps it open, owner 2026-12-30). Replaces the 2026-12-26 tap-the-tile-to-save.
- Delete instead of Save (owner 2026-12-30): in the viewer, on a photo not saved yet (not while a Save runs), after "Delete this photo?" (Cancel or a red Delete). The photo leaves the grid and memory, the ledger marks it `deleting` and it is acknowledged (the ack deletes it in R2), then `deleted`: never fetched again after a reload, never counted as saved or received. The viewer then closes (owner 2026-12-30; it first moved to the next photo). On the summary the session is closed, so only the bytes on the page go (the 48 hour clean-up removes the R2 object).
- The Save hint (`saveMode`): Save Images on iPhone and iPad with the share sheet, another text for other share sheets (Android), and one for downloads. `device.ts` moved to `core/` for both flows.
- Done runs the Stop check (off while it runs, up to 3 s; no ✕ since 2026-12-28), then the sheet; "none" stops at once. While "Photos are still arriving" is open it asks again every 3 s (proposed) and closes as Keep waiting once nothing uploads; no answer keeps the last count. The sheet closes if the screen leaves receiving.
- Summary: Done disposes the receiver and goes Home; Ask for more is Done then a fresh code. If photos are still not saved when the window closes (the session gone), the summary keeps Save (the bytes are still in memory; nothing is acknowledged). The receiver keeps its saved count after close, because the ledger is cleared with the session.
- Leave prompt: `beforeunload` in `travelerFlow.ts` while a shown photo is not saved (Arriving photos are still on the server).

## Tests to add (with the slices)
1. `main.ts` picks the helper flow for `/s/<id>` and the traveler flow for `/ask`, and clears the fragment before the flow loads.
2. Each flow stays under 80 KB gzip (build check).
3. Requester store follows the mobile transitions (create, claimed, expired with the status check, stop, window closed, restore).
4. Cancel on the QR screen calls revoke; Stop calls stop, never revoke; an unanswered stop is retried.
5. Stop sheet (decision 23): arriving from the `uploading` count, taking while the helper is connected, none once it finished; no answer in 3 s counts as uploading.
6. A photo is acknowledged only after Save succeeds; a cancelled share acknowledges nothing.
7. A retried ack never saves twice; after a reload, photos not acknowledged are fetched again.
8. A download that does not decode is not shown and not acknowledged.
9. The requester token is in sessionStorage only and never in a URL.
10. "Open the app" shows only when `getInstalledRelatedApps` reports the app.

Real-device check (A6): iPhone Safari and Android Chrome as traveler, with the other phone helping on the web page and on the app; save to Photos; reload while receiving; Stop with photos uploading; with the app installed, `/ask` offers the app and a scanned code opens it.
