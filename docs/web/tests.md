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
11. The helper socket authenticates with the first message (never in the URL), moves to ended on close 4401 and 4410 without reconnecting, passes `session.finished`, `session.ended` and gone snapshots to the flow (which shows ended), and reconnects after other closes with growing waits reset by a snapshot.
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

## Desktop browsers, manual (proposed; plan.md "Desktop browsers")
To run once the desktop gate is built. They assume both `/ask` and `/s/…` are blocked and the backend is unchanged. Use a fresh helper link (a new session) for each `/s/…` case. The same cases are in manual-tests.xlsx (tab "Desktop (after the gate)"), with columns to record results; its "End-to-end" tab has 70 manual cases for both flows on two phones.

Desktops are blocked:
- D1. Mac Safari, Chrome, Firefox: `/ask` shows the "use your phone" screen; DevTools → Network shows no traveler chunk.
- D2. Windows Chrome, Edge: `/ask` as D1.
- D3. Mac Chrome, a helper link `/s/…#…`: the "scan the code with your phone" screen; the `#…` part is gone from the address bar; no helper chunk loads.
- D4. Any desktop, window as narrow as a phone, reload `/ask`: still blocked.
- D5. Windows touchscreen laptop: `/ask` and a helper link are blocked.
- D6. Any desktop, on a blocked screen: reload, back and forward stay blocked, with no error or blank page.
- D7. Desktop Chrome with a traveler session in the tab (started in phone emulation, emulation then turned off): reload `/ask` is blocked, nothing crashes.
- D8. Any desktop: `/` and `/xyz` are still 404.

Phones and tablets work as today:
- D9. iPhone Safari: `/ask`, ask, get one photo from a helper.
- D10. iPhone Chrome: `/ask` works.
- D11. iPhone Safari, app not installed: scan a helper code with the Camera app; the helper page uploads a photo.
- D12. Android Chrome and Samsung Internet: `/ask` and a helper link work.
- D13. iPad Safari (reports a Mac): `/ask` and a helper link work, not blocked.
- D14. Android tablet Chrome: `/ask` works.
- D15. iPhone Safari with "Request Desktop Website": `/ask` works.
- D16. Android Chrome with "Desktop site": `/ask` works.
- D17. iPhone and Android with the app installed: scanning a helper code opens the app.

Known limits (note what happens):
- D18. Desktop Chrome in DevTools phone emulation: `/ask` works (fine for development).
- D19. Desktop with a user-agent switcher set to iPhone: `/ask` works (the check is not security).
- D20. Desktop past the block as in D19, helper link, an old photo picked: rejected by the 60 s camera rule.

If the `/ask` screen has a QR code:
- D21. Scanning it with a phone opens `/ask` (or the app once it handles `/ask`).

Every blocked screen: wording matches docs/mobile/ui-wording.md, never says "link", reads well in light and dark.
