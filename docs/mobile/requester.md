# Mobile: requester flow

**States**: `idle`, `creating`, `showingQR`, `nobodyScanned`, `claimed`, `receiving`, `stopping`, `summary`, `failed`.

| From | Trigger | To |
|---|---|---|
| idle | `startAsking()` | creating, then showingQR (or failed) |
| showingQR | `session.claimed` | claimed |
| showingQR | `session.expired`, or countdown at zero plus a status check | nobodyScanned |
| nobodyScanned | `tryAgain()` | creating (a fresh session) |
| claimed | first `photo.ready` | receiving |
| claimed, receiving | Stop confirmed | stopping, then receiving with Stop hidden (`stopped`) |
| receiving, stopped | `window.closed`, or a snapshot or status in `closed` | summary |
| summary | done | idle (clears the token) |
| any | snapshot | resynced |

**RequesterSessionStore** owns the state: `startAsking`, `tryAgain`, `stopReceiving`, `finishAndReset`, `restore`, `handleEvent`, `applySnapshot`, `enterBackground`, `enterForeground`. In the background it closes the live connection, so the server pushes for the next photo at once instead of after a missed heartbeat; back in the foreground it reconnects, and the snapshot brings photos sent meanwhile. On `startAsking` it also asks for notification permission and registers the push token. The countdown is display only: at zero with no event the app asks the server before showing "Nobody scanned".

**Screens**: Home (shell), QR, Claimed, Receiving (with PhotoGrid and the Stop sheet), Summary, in-app Gallery. Stop is available on Claimed and Receiving until the traveler stops. Tapping Stop first asks `ReceivingViewModel.isUploading`: true while `GET /sessions/:id/photos` counts something in `uploading` (URL issued, not confirmed); no answer within 3 s counts as true. The sheet shows text A when uploading, otherwise B if at least one photo was saved in this session, otherwise C (owner decision 2026-11-26, texts in docs/mobile/ui-wording.md). Photos waiting on the server or downloading in the app do not change the text.

**Stop behavior** (owner decision 2026-11-26): call `stopSession`. Nothing is cancelled or deleted: downloads in progress go on, and photos already on the server are still fetched, saved and acknowledged as usual. The app stays on Receiving with Stop hidden and the count still updating; push and restore work as before. When the server closes the window (at once if nothing is left) the Summary shows. If the stop call gets no answer, keep Stop hidden and retry with the RealtimeClient's backoff while the app is open, and again on restore; a stop answered by `closed` goes straight to Summary.

**Cancel on the QR screen**: revoke the session (nobody scanned, so there is nothing to keep).

**ReceivingViewModel.processPhoto**, one photo at a time:
1. Check `PhotoLedger`. Already saved? Skip to step 7.
2. `getDownloadUrl`.
3. `DownloadService.download` to a temp file.
4. `DownloadService.verify` (the image must decode).
5. `PhotoSaver.save`, or `LocalGalleryStore.add` if access is denied.
6. `PhotoLedger.markSaved`.
7. `acknowledge`, then `markAcknowledged`. A failure retries and never saves twice.
8. Update the list and count.

Failures in steps 2 to 5 leave the photo pending on the server so the next catch-up fetches it again. `syncPending()` runs on connect using `listPending`. Remove deletes the saved photo from the camera roll and the list; it stays available on each photo while the Receiving screen is showing (no timer).

**Services**: `DownloadService` (`download`, `verify`, `cancelAll`), `PhotoSaver` (Photos framework / MediaStore: `permissionStatus`, `requestPermission`, `save`, `delete`, `openPhotosApp`), `PhotoLedger` (local record: `status`, `markSaved`, `markAcknowledged`, `unacknowledged`, `clear`), `LocalGalleryStore`, `PushRegistrar` (APNs or FCM: `requestPermission`, `currentToken`, `register`, `onTokenRefreshed`).

Platform notes: Android 10 and later saves to the camera roll with no permission, and can delete its own photos without a prompt. iOS needs add-only access to save and full access to delete (with a system confirmation). The denied-permission gallery path is mostly an iOS case.
