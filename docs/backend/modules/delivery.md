# Backend module: Delivery

Rules for how modules depend on each other are in docs/backend/modules/README.md.

Files: `delivery.controller.ts`, `delivery.service.ts`, `delivery.module.ts`, `delivery-window.ts`, `delivery.listener.ts`, `photo-cleanup.ts`, `delivery.events.ts`, `delivery.dto.ts`, `delivery.constants.ts`.

- `listPending(sessionId)`: works in claimed, finished and stopped; refused if the session is revoked, expired or closed. `uploading` is 0 when stopped. Realtime catch-up uses it too.
- `getDownloadUrl(photoId)`: photo must belong to the session and be uploaded. Marks nothing.
- `acknowledge(photoId)`: marks downloaded, deletes the R2 object, publishes `photo.acknowledged`. A failed delete is retried by the sweep.
- `delivery-window.ts`: `loadWindowState` (counts in flight, left, delivered) and the pure `isClosable(state)`: finished with nothing in flight and nothing left, or stopped with nothing left (photos in flight when stopped never arrive, so they do not count).
- `delivery.listener.ts`: `onAcknowledged`, `onFinished`, `onStopped`, `onDiscarded` all call `evaluateWindow(sessionId)`. A stop with nothing left closes the window at once. If closable it calls `Sessions.markClosed` and publishes `delivery.window-closed` with the delivered count. `onRevoked` calls `deleteUndelivered`.
- `photo-cleanup.ts`: `deleteAfterAck`, `deleteMany` (48 hour sweep), `deleteUndelivered(sessionId)` (on revoke; downloaded photos stay).
