# Web: modules

All under `web/src/`. One file, one job. The helper flow is described here; the traveler flow comes with slices A3 to A5 (docs/web/plan.md).

## Shared
| File | Job |
|---|---|
| main.ts, route.ts | Pick the flow from the path; for `/s/<id>#<secret>` read and clear the secret, then lazy-load the helper chunk |
| text.ts | Every string, from docs/mobile/ui-wording.md |
| core/api.ts | fetch wrappers; `{code,message}` errors become `ApiError` with a typed `code` (no answer or a timeout is `NETWORK`) |
| core/realtime.ts | Generic WebSocket: first-message auth, close 4401 and 4410 (gone, no retry), reconnect with jitter reset by a snapshot |
| environments/ | API base, WebSocket URL, store links (public values) |
| styles/ | Global SCSS only (CSP `style-src 'self'`): `_themes.scss` and `_tokens.scss` from designs/, `base.scss` (layout, buttons, chips, banners, dialog, animations, illustration colour classes), `helper.scss`, `traveler.scss` |

## Helper (`helper/`)
| File | Job |
|---|---|
| helperFlow.ts | Entry of the lazy chunk: builds the store and the modules, wires the camera input, online and offline events, lifecycle, realtime and thumbnails, bootstraps the Angular screens, then runs startup |
| linkParser.ts | Session id from the path, secret from the fragment; clears the fragment |
| state.ts | One state object in an Angular signal, with get, set and subscribe for the modules (screens, sheets and flags in flow-and-states.md) |
| startup.ts | Claim (Opening meanwhile), or reuse the tab's token and stored photos after a reload; claim errors become a `codeProblem` reason; Try again |
| flow.ts | Actions after the claim: openCamera, photoPicked (fresh check, encode, queue), finishTapped, finishAnyway, retryFailed, dismissSheet, finish, sessionFinished, sessionEnded, setOnline, pageReturned |
| cameraInput.ts | The visually hidden file input with `capture`; reports the photo or the cancel |
| photoTime.ts | Capture time from EXIF, else `lastModified`; the 60 s freshness rule |
| compressor.ts | Decode with orientation, encode to JPEG under the size limit, and the grid thumbnail |
| photoStore.ts | Photos not yet confirmed in IndexedDB (`picplease-helper`), memory if IndexedDB fails |
| uploader.ts | The queue: waiting, sending, sent, failed; `maxInFlight` slots; offline waits; retries for about a minute; Retry with a new URL |
| tokenStore.ts | Token, limits and sent count in sessionStorage, keyed by session id |
| lifecycle.ts | Visibility, pagehide, `beforeunload`, the camera-app exception, grace finish, resume, idle finish |
| realtime.ts | Maps the helper's WebSocket messages onto flow |
| wiring.ts | Store watchers: one socket per session token; thumbnail URLs follow the photos |
| thumbs.ts | Object URLs for the thumbnails, revoked when a photo leaves |
| ../core/device.ts | iPhone or iPad (the Use Photo hint; moved to core/ in A5b, the traveler's Save Images hint uses it too) |
| screens/ | Standalone OnPush components: `helperApp` (picks the screen), `openingScreen`, `introScreen`, `shootingScreen` (also wrappingUp), `photoTile`, `thanksScreen`, `problemScreen` (code problems and Session ended), `sheetDialog` (native `<dialog>`), and the shared `brand`, `promo`, `icon`, `scenes` (the design's illustrations); `context.ts` is the injection token with the state signal and the actions |

Dependencies point downward: components read the state and call the actions in `screens/context.ts`; modules never import components.
