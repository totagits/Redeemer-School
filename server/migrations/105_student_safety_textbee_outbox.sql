-- Additive delivery metadata only. Existing events remain unchanged.
ALTER TABLE safety_sms_outbox DROP CONSTRAINT safety_sms_outbox_status_check;
ALTER TABLE safety_sms_outbox ADD CONSTRAINT safety_sms_outbox_status_check
 CHECK(status IN ('PENDING_REVIEW','DISPATCHING','RETRY_WAIT','ACCEPTED','SENT','DELIVERED','FAILED','UNKNOWN','CANCELLED','EXPIRED'));
ALTER TABLE safety_sms_outbox
 ADD COLUMN attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),
 ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN claim_id uuid,
 ADD COLUMN claimed_at timestamptz,
 ADD COLUMN provider_batch_id text CHECK(provider_batch_id IS NULL OR provider_batch_id ~ '^[0-9a-fA-F]{24}$'),
 ADD COLUMN provider_device_id text CHECK(provider_device_id IS NULL OR provider_device_id ~ '^[0-9a-fA-F]{24}$'),
 ADD COLUMN accepted_at timestamptz,
 ADD COLUMN last_checked_at timestamptz,
 ADD COLUMN payload_fingerprint text CHECK(payload_fingerprint IS NULL OR payload_fingerprint ~ '^[0-9a-f]{64}$'),
 ADD COLUMN last_error_code text CHECK(last_error_code IS NULL OR length(last_error_code)<=80);
CREATE INDEX safety_sms_dispatch_idx ON safety_sms_outbox(school_id,status,next_attempt_at);
-- No DELETE privilege and no ability to update event/guardian identities.
GRANT UPDATE(status,attempt_count,next_attempt_at,claim_id,claimed_at,provider_batch_id,provider_device_id,
 accepted_at,last_checked_at,payload_fingerprint,last_error_code) ON safety_sms_outbox TO redeemer_runtime;

-- PostgreSQL requires UPDATE privilege on at least one column for FOR SHARE.
-- A fixed-value lock anchor allows only row locking, not changes to verified contacts.
ALTER TABLE safety_guardian_controls ADD COLUMN dispatch_lock_anchor boolean NOT NULL DEFAULT true CHECK(dispatch_lock_anchor);
GRANT UPDATE(dispatch_lock_anchor) ON safety_guardian_controls TO redeemer_runtime;
