# Web: helper screens, states and the one-photo flow

The helper page on Angular (slices A2a and A2b, docs/web/plan.md). Screens and texts follow the design handoff (designs/README.md); wording is in docs/mobile/ui-wording.md ("Web helper" rows). The page uses the phone's own camera app (plan.md decision 9). Mobile names in brackets.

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
