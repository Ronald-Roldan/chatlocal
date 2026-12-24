ALTER TABLE users
  ALTER COLUMN phone_e164 DROP NOT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email VARCHAR(320),
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique
  ON users (email)
  WHERE email IS NOT NULL;

ALTER TABLE verification_codes
  ALTER COLUMN phone_e164 DROP NOT NULL;

ALTER TABLE verification_codes
  ADD COLUMN IF NOT EXISTS email VARCHAR(320);

ALTER TABLE verification_codes
  DROP CONSTRAINT IF EXISTS verification_codes_purpose_check;

ALTER TABLE verification_codes
  ADD CONSTRAINT verification_codes_purpose_check
  CHECK (purpose IN ('signup', 'login', 'change_phone', 'email_verification'));

ALTER TABLE verification_codes
  DROP CONSTRAINT IF EXISTS verification_codes_destination_check;

ALTER TABLE verification_codes
  ADD CONSTRAINT verification_codes_destination_check
  CHECK (phone_e164 IS NOT NULL OR email IS NOT NULL);

CREATE INDEX IF NOT EXISTS verification_codes_email_lookup_idx
  ON verification_codes (email, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  user_agent VARCHAR(500),
  ip_address INET,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_active_idx
  ON auth_sessions (user_id, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx
  ON auth_sessions (expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  action VARCHAR(50) NOT NULL,
  key_hash CHAR(64) NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  blocked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (action, key_hash)
);
