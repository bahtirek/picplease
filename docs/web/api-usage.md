# Web: how the page uses the API

Full contract: docs/backend/api-contract.md and protocol-and-events.md. All calls in `web/src/core/api.ts`; the token always travels in the `Authorization` header or the body, never in a URL.

## Helper (`/s/`)
| Moment | Call | Notes |
|---|---|---|
| Page open | `POST /sessions/:id/claim` with the secret | Store the helper token in sessionStorage |
| A photo | `POST /sessions/:id/photos` | Bearer token; content type image/jpeg |
| Upload | `PUT` signed URL | Use the signed headers exactly |
| After upload | `POST /photos/:id/confirm` | Idempotent, safe to retry |
| Finish | `POST /sessions/:id/finish` | No grace |
| Tab hidden | finish that survives the page closing | JSON body `{ token, graceSeconds: 30 }`, `fetch` keepalive, `sendBeacon` fallback |
| Back to tab | `POST /sessions/:id/resume` | Within the grace window |

Errors: UPLOAD_LIMIT_REACHED means wait for an in-flight photo; SESSION_FINISHED wraps up; SESSION_GONE or UNAUTHORIZED means ended; RATE_LIMITED means retry after a pause.

## Traveler (`/ask`)
| Moment | Call | Notes |
|---|---|---|
| Ask someone nearby | `POST /sessions` | Open, rate limited (10 per minute per IP: RATE_LIMITED has its own text). Store the requester token and the QR in sessionStorage |
| Reload, countdown at zero | `GET /sessions/:id` | The status picks the screen |
| Cancel QR code | `POST /sessions/:id/revoke` | Only before anyone scanned |
| A photo listed | `GET /photos/:id/download`, then `GET` the signed URL | Bytes into memory, decode check |
| Saved | `POST /photos/:id/ack` | Only after Save succeeded; NOT_FOUND and SESSION_GONE count as acknowledged |
| ✕ or Done | `GET /sessions/:id/photos` | The Stop sheet from `uploading` (3 s limit) |
| Stop session | `POST /sessions/:id/stop` | Never revoke; retried until answered |

Realtime: one WebSocket per session from `wsUrl`, first-message auth with the token (helper messages and requester messages in flow-and-states.md; close 4401 or 4410 means gone).

## Config (`web/src/environments/`, public values)
`apiBase`, `wsUrl`, `appStoreUrl` (null hides the link), `appStoreAppId` (null leaves the Smart App Banner out), `playStoreUrl`, `androidPackage`. `environment.ts` is production (`ng build`), `environment.development.ts` local (`ng serve`, API on localhost:3000).
