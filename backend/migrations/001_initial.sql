CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 VARCHAR(16) NOT NULL,
  display_name VARCHAR(100),
  avatar_url TEXT,
  is_phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_phone_e164_format CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS users_phone_e164_unique ON users (phone_e164);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_set_updated_at ON users;
CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS verification_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 VARCHAR(16) NOT NULL,
  purpose VARCHAR(32) NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  attempts SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT verification_codes_purpose_check CHECK (purpose IN ('signup', 'login', 'change_phone')),
  CONSTRAINT verification_codes_attempts_check CHECK (attempts >= 0)
);

CREATE INDEX IF NOT EXISTS verification_codes_lookup_idx
  ON verification_codes (phone_e164, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  recipient_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  client_message_id UUID,
  reply_to_id UUID REFERENCES messages (id) ON DELETE SET NULL,
  message_type VARCHAR(20) NOT NULL DEFAULT 'text',
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'sent',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT messages_different_participants_check CHECK (sender_id <> recipient_id),
  CONSTRAINT messages_type_check CHECK (message_type IN ('text', 'image', 'audio', 'video', 'document', 'location', 'system')),
  CONSTRAINT messages_status_check CHECK (status IN ('sent', 'delivered', 'read', 'failed')),
  CONSTRAINT messages_body_length_check CHECK (char_length(body) BETWEEN 1 AND 4000)
);

CREATE UNIQUE INDEX IF NOT EXISTS messages_sender_client_id_unique
  ON messages (sender_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS messages_recipient_sent_at_idx
  ON messages (recipient_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS messages_sender_sent_at_idx
  ON messages (sender_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS messages_participants_sent_at_idx
  ON messages (sender_id, recipient_id, sent_at DESC);
