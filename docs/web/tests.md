# Web: tests

Vitest with happy-dom through `ng test` (files `*.test.ts` next to the code under `web/src/`), and plain Vitest for the build scripts (`web/scripts/`). fetch, storage, the camera input, the socket and timers are faked (`src/testing/fakeFetch.ts`). `npm test` runs both.

## Both flows
1. `route` picks the helper flow for `/s/<id>` and the traveler flow for `/ask` (also `/ask/`, which Nginx answers 404), and clears the fragment before the helper flow loads.
2. `api` maps each error code to its typed error, and never puts a token in a URL.
3. Each flow stays under 80 KB gzip (`check-size`, run by the build).
4. The dist check refuses inline scripts and styles, other origins, wrong link files, and a missing or wrong manifest.

## Helper
5. linkParser reads id and secret, clears the fragment, and rejects a link with no secret (codeProblem).
6. A claim failure gives codeProblem for a wrong secret and an unknown session alike.
7. photoTime and the freshness rule: older than about 60 s is rejected, no time at all is accepted.
8. compressor output is JPEG, longest edge at most 4032, under 5 MB, with a thumbnail.
9. uploader never exceeds `maxInFlight`, waits offline, retries confirm without duplicating a photo, marks failed after about a minute, Retry asks a new URL.
10. lifecycle: finish with `{ token, graceSeconds: 30 }` on hide (not while the camera app is open), resume within the grace, finish after 2 minutes idle.
11. The helper socket authenticates with the first message (never in the URL), passes `session.finished` and `session.ended` to the flow, and reconnects after other closes with growing waits reset by a snapshot. (Close 4401 and 4410 leading to ended has no helper test yet; the traveler's socket and store test it.)
12. The helper token is stored in sessionStorage only.
13. Screens: each state and sheet shows its design texts; the store links come from the environment.

## Traveler (plan.md tests 3 to 10)
14. The requester store follows the mobile transitions: create, claimed, expired with the status check, stop, window closed, restore after a reload.
15. Cancel on the QR screen calls revoke; Stop calls stop, never revoke; an unanswered stop is retried.
16. The Stop sheet: arriving from the `uploading` count, taking while the helper is connected, none once it finished; no answer in 3 s counts as uploading.
17. A photo is acknowledged only after Save succeeds; a cancelled share acknowledges nothing.
18. A retried ack never saves twice; after a reload, photos not acknowledged are fetched again.
19. A download that does not decode is not shown and not acknowledged.
20. The requester token is in sessionStorage only and never in a URL.
21. "Open the app" shows only when `getInstalledRelatedApps` reports the app; the Smart App Banner is added only with an App Store id.

## Real-device checklist
docs/web/deploy.md: iPhone Safari and Android Chrome, both flows, with the other phone helping on the web page and in the app.
