# Web: screens, states and flows

Helper first, then the traveler (`/ask`). The helper page on Angular (slices A2a and A2b, docs/web/plan.md). Screens and texts follow the design handoff (designs/README.md); wording is in docs/mobile/ui-wording.md ("Web helper" rows). The page uses the phone's own camera app (plan.md decision 9). Mobile names in brackets.

## Screens (`state.screen`)
| Screen | When | Shows |
|---|---|---|
| opening [claiming] | The claim runs | Town scene, spinner, skeleton rows, Open camera disabled |
| intro (web only) | After the claim, before the first photo; a reload with no photos | The three steps and Open camera; the Use Photo hint on iPhone and iPad |
| shooting [shooting] | The first photo was accepted; a reload with photos or a sent count | Sail scene, "Nice shots!", chips (sent, sending, waiting, didn't send), the photo grid, Take another and Finish |
| wrappingUp [wrappingUp] | Finish, Finish anyway, the idle finish, or the server finished, while photos with a URL still send | The grid with "Keep this page open…" and no buttons; then thanks |
| thanks [done] | Everything sent and the session finished | Full-screen celebration, "All sent!", Try PicPlease (opens /ask) |
| codeProblem [codeProblem] | The claim failed, or the link has no secret | used: "Someone else is already helping"; invalid (wrong, unknown, expired, cancelled: they look the same on purpose): "This code doesn't work"; unreachable (no answer or a server error): "Can't connect" with Try again (same secret) |
| ended [Session ended modal] | Stopped, revoked, expired or closed (SESSION_GONE, UNAUTHORIZED, WebSocket 4401 or 4410) | "The session has ended" with how many photos reached their phone (left out with none) |

The dead ends (code used, code invalid, Session ended) show the small Try PicPlease card. The privacy link is hidden until a privacy policy URL exists.

## On the grid (combine; offline banner on top)
| Flag | When | Shows |
|---|---|---|
| `online` false | The browser's offline event | Warning banner, "N waiting" chip, cloud badge on waiting tiles, "You can keep taking photos…"; Take another stays on and photos queue in IndexedDB |
| `full` | Online and `limits.maxInFlight` photos hold a slot | "5 photos are sending. You can take another in a moment." and Take another disabled |
| failed photos | A photo still fails after about a minute | Dimmed tile with a red badge, "N didn't send" chip, red card with Retry (a new URL per failed photo) |
| `keepOpen` | The helper came back to the page while photos were sending | Accent banner "Keep this page open until your photos are sent."; it goes when they are sent. `beforeunload` warns while photos are not sent |
| `preparing` | A photo from the camera app is being checked and encoded | Take another (Open camera on the intro) disabled |

## Sheets (`state.sheet`, native `<dialog>`)
| Sheet | When | Buttons |
|---|---|---|
| photoRejected | The photo is more than about 60 s old (a gallery pick); never uploaded or stored | Open camera (focused) / Cancel |
| photoUnreadable | `createImageBitmap` or the encode fails | Open camera (focused) / Cancel |
| finishPending | Finish while photos are not all sent | No failed photos: "Photos still sending", live "N photos left" and "S of T" with a progress bar, Wait (focused) / Finish anyway. Failed photos: "Some photos didn't send" with how many, Retry (focused) / Finish anyway |

Esc and a tap on the backdrop mean the safe action (Cancel, Wait). If the last photo sends while finishPending is open, the page finishes and goes to thanks. Finish anyway calls finish at once (no grace) and drops the photos with no upload URL yet; the others finish while wrappingUp shows.

## One-photo flow
1. Open camera or Take another (inside the tap) clicks the hidden file input (`accept="image/*"`, `capture="environment"`); the camera app opens.
2. The photo comes back: capture time from EXIF, else `File.lastModified`; older than 60 s is rejected (photoRejected), no time at all is accepted.
3. Encode: 4032 px longest edge, JPEG 0.8 (0.5, 0.35 over the size limit), plus a 360 px thumbnail for the grid; a failure shows photoUnreadable. The re-encode drops EXIF and location.
4. Queue: stored in IndexedDB until confirmed; request the upload URL, PUT to R2 with the signed headers, confirm. At most `maxInFlight` photos hold a slot. Offline, photos wait and send when the connection is back.

## Leaving the page
- From the Open camera tap until the camera app returns a photo or is cancelled (or 3 s after the page is visible again with neither), hiding is not leaving: no grace finish, and the idle timer waits.
- Any other hide while shooting: finish with a 30 s grace once per hidden period, JSON `{ "token": "...", "graceSeconds": 30 }` with `fetch` keepalive, `sendBeacon` as the fallback.
- Visible again within the grace: resume (SESSION_FINISHED wraps up; SESSION_GONE or UNAUTHORIZED goes to ended; no answer carries on). After the grace: wrap up without resume.
- 2 minutes on the grid with nothing sending, no sheet, no photo being prepared and the camera closed: finish.
- WebSocket from the claim until thanks, ended or codeProblem: `session.finished` (or a snapshot in finished) wraps up; `session.ended`, a snapshot in revoked, expired, closed or stopped, or close 4401 or 4410 goes to ended. Other closes reconnect after 1 to 30 s with jitter, reset by each snapshot.
- A reload restores the tab's token, the photos not yet confirmed and the sent count. The token, the sent count and the stored photos are removed on thanks and ended.

# Traveler (`/ask`)

The same states as the mobile requester (docs/mobile/requester.md), built in A3 to A5b. Screens and texts from the design (designs/, decisions 22 and 23); wording in docs/mobile/ui-wording.md ("Web traveler" rows).

## Screens (`state.screen`)
| Screen | When | Shows |
|---|---|---|
| opening | `/ask` opened, the tab's stored session is being checked | Home with Ask someone nearby waiting |
| home | No session in this tab | Title, privacy chip, How it works steps, Ask someone nearby, the Get the app card (store links that are set); on Android with the app installed, the Open the app card instead |
| creating | `POST /sessions` in flight | Ask someone nearby busy ("Creating…") |
| createFailed | The create failed | The alert in place of the steps (connection, or rate limited), Try again |
| showingQR | Session created | The QR (`qrPngBase64` as a `data:` image), countdown, ✕; screen kept on (Wake Lock). ✕ opens "Cancel this QR code?": only Cancel QR code revokes |
| nobodyScanned | `session.expired`, or the countdown at zero and a status check | Nobody scanned, Try again (a fresh session), ✕ back home |
| claimed | `session.claimed` | The receiving layout with waiting tiles, Save off |
| receiving | The first photo shown | The grid: Arriving, not saved and saved tiles; Save all; a tap opens the photo big (Save photo or Delete there while not saved); the Save hint |
| stopping / stopped | Stop confirmed; the stop call on its way / answered | Receiving with Done hidden, still receiving what the helper sent |
| summary | `window.closed`, or a snapshot or status in `closed` | How many saved, Done (home) and Ask for more (Done, then a fresh code); Save stays if photos were never saved |

Chips on the grid, in order: Reconnecting, Not saved yet (the last Save cancelled or failed), Session stopped, Your helper is done, else Still taking photos. Receiving has no ✕; Done is hidden once the session ends, by Stop or by the helper's Finish (owner 2026-12-28).

## Stop (decision 23)
Done asks `GET /sessions/:id/photos` first (up to 3 s, off meanwhile): "Photos are still arriving" with the progress box while the helper uploads or with no answer, else "Stop the session?"; with nothing left to send, stop at once. Stop calls stop, never revoke; an unanswered stop is retried with the realtime backoff while the page is open, when it comes back, and after a reload.

## One photo
One at a time: ledger check (acknowledged: skip; saved: ack only), `GET /photos/:id/download`, fetch the signed URL into a Blob, check it decodes (`createImageBitmap`), show it as not saved. Bytes stay in memory only. A failed step retries (1, 2, 4, 8 s); after 5 failures, or NOT_FOUND, UNAUTHORIZED, SESSION_GONE or INVALID_REQUEST, the photo leaves the grid until a listing names it again.

## Save and ack
Save hands the shown photos not saved yet to the share sheet as JPEG files (`navigator.canShare({ files })`; iPhone: Save Images puts them in Photos), else one `<a download>` per photo. Only a completed share or download marks them saved in the ledger and queues `POST /photos/:id/ack`; a cancelled share (AbortError) or a failure changes nothing. Acks go one at a time and retry without end while the page is open; NOT_FOUND and SESSION_GONE count as acknowledged. The server closes the window when every photo is acknowledged and the helper can send no more, so the summary comes after everything is saved.

## Reload and leaving
- A reload restores the tab's session from sessionStorage and asks its status: pending shows the stored QR again (no stored QR: revoke, home); claimed, finished or stopped reconnect, and photos not acknowledged download again; anything else goes home. No answer carries on from what the tab knows until the socket's snapshot.
- The browser's "Leave page?" prompt (`beforeunload`) shows while a shown photo is not saved (proposed).
- No push on the web: the socket stays open while hidden; on return it reconnects at once and the snapshot brings what was sent meanwhile.

## Opening the native app
- iPhone: the Smart App Banner (`apple-itunes-app`, `app-argument=https://picplease.app/ask`), added by the traveler flow only when `appStoreAppId` is set; with the app installed it shows Open. Whether Safari honours a tag added by script is checked on the device (deploy.md).
- Android: `navigator.getInstalledRelatedApps()` with the manifest's `related_applications` (the Play app `app.picplease`). When it reports the app, Home shows Open the app, an `intent://picplease.app/ask#Intent;scheme=https;package=app.picplease;end` link. Chrome reports it only once the app declares the website (`asset_statements`, slice N2); until then the store links show.
- `/ask` goes into `apple-app-site-association` only after an iOS build that handles `/ask` is the one people have (slice N1).
