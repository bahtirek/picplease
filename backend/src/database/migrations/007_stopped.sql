-- Owner decision 2026-11-26: the requester's Stop moves a session to `stopped`. Photos
-- already uploaded are still delivered; the helper can send no more.
ALTER TABLE sessions DROP CONSTRAINT sessions_state_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_state_check
  CHECK (state IN ('pending', 'claimed', 'finished', 'stopped', 'revoked', 'expired', 'closed'));
ALTER TABLE sessions ADD COLUMN stopped_at timestamptz;
