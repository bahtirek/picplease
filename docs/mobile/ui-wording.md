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
| Web helper: source | Owner decisions 2026-12-25 (docs/web/plan.md 13 and 20): the design's texts (designs/screens/helper-*.html) replace the earlier web helper rows; the page uses the phone's camera app. All in web/src/text.ts |
| Web helper: Opening | "Opening…" / "Checking the code. This only takes a moment." with "Open camera" disabled |
| Web helper: intro | "You’re taking a photo for someone" / "This page uses your camera to take photos for the person who asked. Photos won’t be saved on your phone."; steps "Take a few photos", "They go straight to their phone", "Tap Finish when you’re done"; button "Open camera" |
| Web helper: Use Photo hint | iPhone and iPad only, above the camera button: "After each shot, tap “Use Photo”" |
| Web helper: grid | Title "Nice shots!"; chips "N sent", "N sending", "N waiting", "N didn’t send"; buttons "Take another" and "Finish"; tile labels (screen readers) "Photo N, sent" / "Photo N, sending" / "Photo N, waiting" / "Photo N, didn’t send" |
| Web helper: offline | Banner "You’re offline. Photos will send when you’re back online."; above the button "You can keep taking photos. They’ll wait here." |
| Web helper: 5 sending | "5 photos are sending. You can take another in a moment." (the first sentence bold), Take another disabled |
| Web helper: upload failed | Card "1 photo didn’t send. Check your connection and try again." (N photos) with "Retry" |
| Web helper: keep open | Banner "Keep this page open until your photos are sent." (also while wrapping up after Finish, with no buttons) |
| Web helper: All sent | "All sent!" / "Thanks for helping"; card "Traveling soon?" / "Get your photos taken the same way." with "Try PicPlease" (opens /ask) |
| Web helper: code invalid | "This code doesn’t work" / "It may have expired or been cancelled. Ask the person to show you a new QR code, then scan it with your camera app." |
| Web helper: code used | "Someone else is already helping" / "Another phone scanned this code first. Only one person can send photos for each code, so there’s nothing for you to do. Thanks anyway!" |
| Web helper: Can't connect | "Can’t connect" / "We couldn’t check the code. Make sure you’re online, then try again." with "Try again" |
| Web helper: Session ended | "The session has ended" / "The person stopped it, or it closed after 2 minutes without photos. N photos reached their phone. Nothing is saved on yours." ("1 photo reached their phone."; the sentence is left out with none) |
| Web helper: dead-end promo | "Traveling soon? Get your own photos taken the same way." with "Try PicPlease" (code invalid, code used, Session ended) |
| Web helper: photo rejected | Sheet "Take a new photo" / "This photo is from your gallery. Only photos taken just now can be sent." with "Open camera" and "Cancel" |
| Web helper: photo unreadable | Sheet "This photo can’t be sent" / "It couldn’t be opened on this phone. Please take it again." with "Open camera" and "Cancel" |
| Web helper: Finish while sending | Sheet "Photos still sending" / "A few photos are still uploading. Please wait until the upload completes."; progress "N photos left" and "S of T"; "Wait" and "Finish anyway"; "If you finish now, photos that already started will still arrive." |
| Web helper: Finish with failed photos | Sheet "Some photos didn’t send" / "1 photo didn’t send. If you finish now, it won’t be sent." ("N photos didn’t send. … they won’t be sent."); "Retry" and "Finish anyway" |
| Web helper: privacy link | Hidden until a privacy policy URL exists |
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
