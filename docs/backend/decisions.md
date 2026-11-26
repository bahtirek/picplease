# Backend: decision log

| Decision | Value |
|---|---|
| Helper finish | Explicit `finish` call, plus a 30 second grace when the app goes to the background, plus automatic finish after 2 idle minutes |
| Requester identity | Device-held `requester_token` issued at session creation. No accounts. |
| Tokens | Opaque random, stored hashed (SHA-256). Format `sessionId.random`. "Device-bound" means possession-based. |
| Requester stop | Owner decision 2026-11-26: Stop moves the session to `stopped`. No new uploads; uploads in progress are dropped (their confirm is refused, the stale-upload job deletes any object that lands). Photos already uploaded stay and are delivered. Nothing is deleted by Stop. |
| After revoke | Photos already downloaded stay on the phone. Photos not yet downloaded are deleted from R2 immediately. Late uploads arriving after a revoke are deleted by the stale-upload job. |
| Confirm upload | The client calls confirm after its PUT. The server verifies the object with a head request. R2 event notifications are a later hardening. |
| Upload URL timing | Requested at the shutter, in parallel with compression, signed for the 5 MB maximum. The head check enforces the real size. |
| Session row retention | Deleted at 48 hours with the photos |
| EventBus | Postgres `LISTEN/NOTIFY` behind an interface. In-memory for tests. Redis later. |
| Limits | 5 in flight, 5 MB per photo, 10 minute upload URL, 10 minute download URL (owner decision, slice 7c), JPEG only (owner decision, slice 7b) |
| Proposed rate limits | 10 per minute per IP for create and claim |

| Lifetime photo cap | None for now (owner decision, slice 8b). Only the 5 in flight limit. |
| 36 hour reminder push | Dropped for now (owner decision, slice 8b). |
| Push burst | At most one photo push per session per 30 s, plus a per-session collapse key (owner decision, slice 8b; lowered from 60 s on 2026-11-21 so a second push comes sooner). |
| Push client | APNs and FCM through Node built-ins (`node:http2`, `fetch`, `node:crypto`), no push library (owner decision, slice 8b). |
| Deploy | Build on the owner's machine, rsync the compiled release to `/opt/picplease/releases/`, switch the `current` symlink, migrate through a one-shot unit, restart; `/health` reports commit and build time; app runs as user `picplease`; `pgboss` schema created once by an admin (owner decisions, slice 9; docs/backend/deploy.md). |

Open (not decided): content moderation (must be settled before launch).
