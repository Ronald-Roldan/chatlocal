ALTER TABLE verification_codes
  DROP CONSTRAINT IF EXISTS verification_codes_purpose_check;

ALTER TABLE verification_codes
  ADD CONSTRAINT verification_codes_purpose_check
  CHECK (purpose IN ('signup', 'login', 'change_phone', 'email_verification', 'password_reset'));
