# Mobile: UI wording

From the original spec unless marked.

| Where | Text |
|---|---|
| Requester Home | "Ask someone nearby" |
| QR expired modal | "Nobody scanned" with a "Try again" button |
| Stop sheet | Owner decision 2026-11-26, replaces the 2026-11-21 texts. A, the helper is uploading: "Stop the session? Pics are still uploading. You'll keep the ones already received." B, not uploading and some pics received: "Stop the session?" (owner decision 2026-11-28, was "Stop the session? You'll keep the pics already received.") C, not uploading and none received: "Stop the session? No pics received yet." Buttons "Keep waiting" (the default, bold) and "Stop" in the normal style, not red: Stop deletes nothing |
| Helper buffer full | "All 5 sending, one second…" |
| Helper sending toast | "Sending…", brief, fades by itself |
| Helper Wrap-up | "Thanks for helping! Still sending in the background." with "Done" |
| Helper session ended | Modal: "Session ended. Thanks for your help!" |
| Requester Summary | "N photos received" with a link to Photos |
| Code already used | proposed: "This code was already used" |
| Code invalid or expired | proposed: "This code isn't valid anymore" |
| Offline | proposed: "No connection. You need to be online to help." |
| QR screen title | proposed (iOS slice): "Ask them to scan this code", with a countdown and "Cancel" |
| Claimed, waiting for the first photo | proposed (iOS slice): "They're taking your photos…" |
| Summary buttons | proposed (iOS slice): "Open Photos", "Done", and "View photos kept in the app" when some went to the in-app gallery |
| Photos kept in the app | proposed (iOS slice): "Photo access is off, so photos are kept in the app." |
| Remove | proposed (iOS slice): "Remove" (long press on a photo); failure "Couldn't remove that photo." |
| Create failed | proposed (iOS slice): offline "No connection. Check your internet and try again."; rate limited "Too many tries. Wait a minute and try again."; else "Something went wrong. Try again." |
| Photo library usage texts (iOS) | proposed: add-only "PicPlease saves the photos people take for you to your library."; full "PicPlease needs full access only to remove a received photo you choose to delete." |
| Web: intro (first screen after the scan) | owner wording 2026-11-28 (redesign, docs/web/HelperIntroView mockup): wordmark "PicPlease"; heading "Thanks for helping!"; "This page uses your camera to take a pic and send it to the other phone. The pic won't be saved on your phone."; ("No app. No sign-up." removed by the owner 2026-11-28); three pictured steps "Take a few photos", "Tap Finish" (owner 2026-11-28: matches the camera screen's Finish, not the mockup's "Tap Done"), "Photos go to their phone" with "Nothing is saved on yours."; button "Start camera"; under it "Your browser will ask for camera access." |
| Web: camera access | proposed (web W5): "To take their photos, PicPlease needs your camera." Button "Allow camera" |
| Web: no camera, denied | proposed (web W5): "Camera access is off. Turn it on for this site in your browser settings, then reload." |
| Web: no camera, unavailable | proposed (web W5): "This browser can't use the camera. Try another browser, or get the app." |
| Web: code problem, server unreachable | the Offline text: "No connection. You need to be online to help." |
| Web: shooting | proposed (web W5): shutter label (screen readers) "Take photo"; link "Finish"; count "N sent" |
| Web: get the app (after the thank-you and on no camera) | proposed (web W5): "Get the app" with "App Store" and "Google Play" buttons; a button is hidden while its store link is not set |
| Web: after Finish, photos still sending | proposed (web W5, owner's wording): "Sending photo, please keep this open." with the sent count; the mobile "Still sending in the background" is not used because closing the tab stops uploads |
| Web: everything sent | proposed (web W5): "Thanks for helping!" then Get the app |
| Web traveler: home (`/ask`) | proposed (web plan, owner to approve): the Requester Home text "Ask someone nearby"; on Android with the app installed, a button "Open the app" |
| Web traveler: QR, Nobody scanned, Claimed, Stop sheet, create failed | the same texts as the app rows above |
| Web traveler: receiving | proposed (web plan, owner to approve): "Keep this page open to get your photos."; button "Save" (all photos not saved yet, and on each photo); under the grid "Photos aren't saved until you tap Save." |
| Web traveler: after Save | proposed (web plan, owner to approve): "Saved" on each saved photo |
| Web traveler: a photo could not be fetched | proposed (web plan, owner to approve): nothing shown; it is fetched again on the next catch-up |
| Web traveler: summary | proposed (web plan, owner to approve): "N photos received" with "Done" (no "Open Photos": a web page cannot open the Photos app) |
| Helper scan screen | proposed (iOS helper slice): "Scan the code on their phone" with "Cancel" |
| Helper camera | proposed (iOS helper slice): shutter label (screen readers) "Take photo"; link "Finish"; count "N sent" |
| Helper everything sent | proposed (iOS helper slice): "Thanks for helping!" with "Done" (Wrap-up text while photos still send) |
| Helper code problem and Session ended buttons | proposed (iOS helper slice): "OK" |
| Helper camera denied | proposed (iOS helper slice): "Camera access is off. Turn it on in Settings to help." Buttons "Open Settings" and "Cancel" |
| Code scanned while helping or asking | owner wording 2026-11-21: alert "You're already in a session. Finish it first, then scan the new session code." with "OK" |
| Camera usage text (iOS) | proposed: "PicPlease uses the camera to scan a code and take photos for the person you're helping." |
