CREATE TABLE IF NOT EXISTS message_pins (
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, message_id)
);

CREATE INDEX IF NOT EXISTS message_pins_user_created_idx
  ON message_pins (user_id, created_at DESC);
