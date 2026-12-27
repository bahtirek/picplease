# Web: modules

All under `web/src/`. One file, one job. Never import one flow from the other, or either from `main.ts` statically.

## Shared
| File | Job |
|---|---|
| main.ts, route.ts | Pick the flow from the path: `/s/<id>#<secret>` reads and clears the secret, then lazy-loads the helper chunk; `/ask` lazy-loads the traveler chunk |
| text.ts | Every string, from docs/mobile/ui-wording.md |
| core/api.ts | fetch wrappers; `{code,message}` errors become `ApiError` with a typed `code` (no answer or a timeout is `NETWORK`) |
| core/realtime.ts | Generic WebSocket: first-message auth, close 4401 and 4410 (gone, no retry), reconnect with jitter reset by a snapshot |
| core/storage.ts | The sessionStorage shape both flows' token stores use (tests pass a map, or a store that throws) |
| core/wakeLock.ts | Keeps the screen on (the traveler's QR) |
| core/device.ts | iPhone or iPad (iPadOS reports a Mac): the helper's Use Photo hint, the traveler's Save Images hint |
| ui/ | Components both flows use: `brand` (logo and wordmark), `icon` (the design's line icons) |
| environments/ | `environment.ts` (production) and `environment.development.ts` (`ng serve`): API base, WebSocket URL, store links, App Store app id, Android package (public values) |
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
| screens/ | Standalone OnPush components: `helperApp` (picks the screen), `openingScreen`, `introScreen`, `shootingScreen` (also wrappingUp), `photoTile`, `thanksScreen`, `problemScreen` (code problems and Session ended), `sheetDialog` (native `<dialog>`), `promo` (the Try PicPlease card), `scenes` (the design's illustrations); `context.ts` is the injection token with the state signal and the actions |

## Traveler (`traveler/`)
| File | Job |
|---|---|
| travelerFlow.ts | Entry of the lazy chunk: builds the store, the API, the socket, the wake lock and a `PhotoReceiver` per session, adds the Smart App Banner, asks whether the Android app is installed, wires visibility and the `beforeunload` prompt, bootstraps the screens, then restores |
| requesterStore.ts | The session's states in an Angular signal (flow-and-states.md): create, QR, revoke, claim, stop (retried until answered), summary, restore after a reload |
| tokenStore.ts | `picplease.requester.current` (the session id) and `picplease.requester.<id>` (token, the QR until someone scans, a stop not answered yet) in sessionStorage |
| realtime.ts | Maps the requester's WebSocket messages: `snapshot`, `session.claimed`, `photo.ready`, `session.expired`, `window.closed`; close 4401 or 4410 is gone |
| countdown.ts | Seconds left on the QR (display only; the store asks the server at zero) |
| receiver.ts | `PhotoReceiver`: one photo at a time (ledger check, download URL, bytes, decode check, shown), Save, the acks, the Stop check, close and dispose |
| download.ts | `fetchPhoto` (signed URL, no credentials, no referrer, 60 s limit) and `decodes` (`createImageBitmap`) |
| photoLedger.ts | `picplease.ledger.<id>`: which photos were saved and acknowledged (ids and status only, never bytes) |
| photoSaver.ts | The share sheet with JPEG files, else one `<a download>` per photo; `sharesFiles()` picks the Save hint |
| nativeApp.ts | `isAppInstalled` (Chrome's `getInstalledRelatedApps`), the `intent://` link for Open the app, the Smart App Banner meta tag |
| screens/ | Standalone OnPush components: `travelerApp` (picks the screen), `homeScreen` (also creating and createFailed; Get the app, or Open the app), `qrScreen` (also Nobody scanned, and the Cancel sheet), `receivingScreen` (claimed to summary, with the Stop sheets), `scenes`; `context.ts` is the injection token with the state signals, the actions and the store and app values |

Dependencies point downward: components read the state and call the actions in `screens/context.ts`; modules never import components.
