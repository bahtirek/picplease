# Backend: session states and data model

## Session state machine

States: `pending`, `claimed`, `finished`, `stopped`, `revoked`, `expired`, `closed`.

| Move | Trigger | Allowed from |
|---|---|---|
| to `claimed` | helper claims | `pending` |
| to `finished` | helper finishes, grace timer ends, or idle sweep | `claimed` |
| to `stopped` | requester stops (owner decision 2026-11-26) | `claimed`, `finished` |
| to `closed` | delivery window closes | `finished`, `stopped` |
| to `revoked` | requester cancels the QR screen (or calls revoke) | `pending`, `claimed`, `finished` |
| to `expired` | 5 minute timer | `pending` |

`stopped` is like `finished` for the requester (photos already uploaded are still delivered) and like `revoked` for the helper (the helper token stops working, so no new uploads and no confirms; uploads still in progress are dropped). Revoke deletes undelivered photos; stop never does.

`revoked`, `expired` and `closed` are terminal. All moves are conditional database updates ("only if the state is still X"), so races resolve in the database.

## Data model

**sessions**: `id` (random UUID), `state`, `secret_hash`, `helper_token_hash`, `requester_token_hash`, `created_at`, `expires_at` (created + 5 min), `claimed_at`, `finished_at`, `closed_at`, `revoked_at`, `last_activity_at`, `photos_in_flight` (migration 005), `last_push_at` (migration 006, the 60 s push cooldown), `stopped_at` (migration 007, which also adds `stopped` to the state check).

**photos**: `id` (random UUID), `session_id` (cascade delete), `r2_key`, `status` (`pending` or `uploaded`), `content_type`, `size_bytes`, `url_expires_at`, `created_at`, `uploaded_at`, `downloaded_at`, `object_deleted_at`.

**devices**: `id`, `session_id` (cascade delete), `platform` (`ios` or `android`), `push_token`, `created_at`. Unique on session and token.

Indexes: sessions on (`state`, `last_activity_at`) and on `created_at`; photos on (`session_id`, `status`) and on `created_at`.

Migrations are ordered plain `.sql` files: `001_sessions`, `002_photos`, `003_devices`, `004_indexes`, `005_photos_in_flight`, `006_push_cooldown`, `007_stopped`.

R2 object key: built by the server only, `sessions/{sessionId}/{photoId}.jpg`. Never from client input.
