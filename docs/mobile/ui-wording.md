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
| Web traveler: source | Owner decision 2026-12-26 (docs/web/plan.md 22): the design's texts (designs/screens/traveler-*.html) replace the earlier web traveler rows for Home to the summary (decisions 22 and 23). All in web/src/text.ts |
| Web traveler: home (`/ask`) | "Let a stranger take your photo with their phone."; chip "No account · Nothing stays on their phone"; steps (label "How it works") "1. Show your QR code", "2. They take the shot", "3. Photos land on your phone"; button "Ask someone nearby" (owner 2026-12-28, was the design's "Ask for a photo"; "Creating…" while it runs); card "Get the app for auto-save to Photos" with "App Store" and "Google Play" (each only when its store URL is set). Privacy and How it works links hidden until they have pages. On Android with the app installed (A6, design traveler-state-open-app), the card instead: "**PicPlease is on this phone.** Photos save straight to your gallery." with "Open the app" |
| Web traveler: create failed | Alert "Couldn’t start." then "Check your connection and try again." (rate limited: "Too many tries. Wait a minute and try again."); button "Try again" |
| Web traveler: QR | ✕ (label "Cancel"); chip "Expires in M:SS" (spoken once a minute, then at 0:30 and 0:10); "Show this to someone" / "Ask them to scan it with their phone camera. No app needed."; QR label "QR code to join your photo session"; "Waiting for someone to scan…", while the socket is down "Reconnecting…" |
| Web traveler: Cancel sheet | ✕ on the QR: "Cancel this QR code?" / "No one has scanned it yet. You can make a new one anytime." with "Keep showing" and "Cancel QR code" (red, revokes) |
| Web traveler: Nobody scanned | Chip "Expired"; "Nobody scanned" / "The code expired after 5 minutes. Make a fresh one and try again."; "This code no longer works"; button "Try again"; ✕ goes back to Home |
| Web traveler: Connected (claimed) | "Connected!"; chip "Still taking photos…"; "Photos appear here as soon as they’re taken." |
| Web traveler: receiving | Owner decision 2026-12-26 (docs/web/plan.md 23), the design's texts: "Done" (the design's ✕, label "Stop session", removed by the owner 2026-12-28; Done hidden once the helper finished or after Stop); title "N photos received" ("1 photo received"; "Connected!" until a photo shows); chips "Still taking photos…", while the socket is down "Reconnecting… new photos will catch up"; Arriving tile "Arriving" (label "Photo arriving"); tile labels "Photo N", "Photo N, not saved yet", "Photo N, saved"; hint on iPhone and iPad "In the next menu, tap **Save Images**"; button "Save all to Photos" |
| Web traveler: Not saved yet | Design: chip "S saved · U not saved yet"; "**Not saved yet.** The save was cancelled or didn’t finish."; button "Save N photos" ("Save 1 photo") |
| Web traveler: Stop sheet | Design (replaces texts A, B and C on the web): "Photos are still arriving" / "1 photo is on its way. If you stop now, it won’t reach you."; progress "1 photo arriving" and "R of T"; "Stop the session?" / "Your helper may still be taking photos. The N photos you’ve received will stay here."; both "Keep waiting" and "Stop session" (red) |
| Web traveler: summary | Design: "N photos saved" ("1 photo saved"); chip "All saved to your gallery"; "The session is closed. Nothing is left on the helper’s phone."; "Done" and "Ask for more" |
| Web traveler: rows not in the design | Claude's drafts, owner approved 2026-12-26 (web only; the native apps keep their rows): 1 photo as above; Stop sheet with no answer "Photos may still be on their way. If you stop now, they won’t reach you." (no progress box), N photos "N photos are on their way. If you stop now, they won’t reach you."; "Stop the session?" with 1 photo "…The photo you’ve received will stay here.", with none "Your helper may still be taking photos. You haven’t received any yet."; summary with none "No photos received" (no chip); hint where Save opens another share sheet (Android) "In the next menu, choose where to save them.", where it downloads "The photos download to your phone."; a tap on a photo opens it big (owner approved 2026-12-29, replaces "Save photo N" on the tile): tile label "Open photo N", the viewer "Photo N of M" (screen readers), "Close", "Save photo" on a photo not saved yet; beside it "Delete" (owner approved 2026-12-30), which asks "Delete this photo?" "It will be removed for good and won’t be saved." with "Cancel" (the default) and a red "Delete"; after Stop, chip "Session stopped" |
| Web traveler: helper finished | Owner approved 2026-12-28 (web only): once the helper finished (`session.finished` or a snapshot in finished), chip "Your helper is done" instead of "Still taking photos…"; while photos are not saved yet, hint "Save your photos to finish." |
| Helper scan screen | proposed (iOS helper slice): "Scan the code on their phone" with "Cancel" |
| Helper camera | proposed (iOS helper slice): shutter label (screen readers) "Take photo"; link "Finish"; count "N sent" |
| Helper everything sent | proposed (iOS helper slice): "Thanks for helping!" with "Done" (Wrap-up text while photos still send) |
| Helper code problem and Session ended buttons | proposed (iOS helper slice): "OK" |
| Helper camera denied | proposed (iOS helper slice): "Camera access is off. Turn it on in Settings to help." Buttons "Open Settings" and "Cancel" |
| Code scanned while helping or asking | owner wording 2026-11-21: alert "You're already in a session. Finish it first, then scan the new session code." with "OK" |
| Camera usage text (iOS) | proposed: "PicPlease uses the camera to scan a code and take photos for the person you're helping." |
