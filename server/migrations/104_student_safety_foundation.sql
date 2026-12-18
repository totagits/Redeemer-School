-- SC-02: additive, tenant-scoped safety module. API remains disabled by default.
INSERT INTO permissions(code,description) VALUES
 ('safety.scan','Verify assigned learners and record supervised movement'),
 ('safety.manage','Manage safety assignments and verify safeguarding controls')
ON CONFLICT(code) DO NOTHING;

ALTER TABLE user_accounts DROP CONSTRAINT IF EXISTS user_accounts_role_check;
ALTER TABLE user_accounts ADD CONSTRAINT user_accounts_role_check CHECK(role IN
 ('SCHOOL_ADMIN','CAMPUS_ADMIN','PRINCIPAL','REGISTRAR','TEACHER','DEPARTMENT_HEAD','FINANCE','HR_MANAGER',
  'INVENTORY_MANAGER','PARENT','STUDENT','AUDITOR','SECURITY_OFFICER','BUS_OPERATOR'));

-- Existing schools only. New schools must provision these roles explicitly before activation.
INSERT INTO school_roles(school_id,code,name,is_system_role,active)
SELECT s.id,r.code,r.name,true,true FROM schools s CROSS JOIN
 (VALUES ('SECURITY_OFFICER','Security officer'),('BUS_OPERATOR','Bus driver / attendant')) r(code,name)
ON CONFLICT(school_id,code) DO NOTHING;
INSERT INTO role_permissions(school_id,role_id,permission_code)
SELECT school_id,id,'safety.scan' FROM school_roles WHERE code IN ('SECURITY_OFFICER','BUS_OPERATOR')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(school_id,role_id,permission_code)
SELECT school_id,id,'safety.manage' FROM school_roles WHERE code IN ('SCHOOL_ADMIN','CAMPUS_ADMIN','PRINCIPAL')
ON CONFLICT DO NOTHING;

CREATE TABLE safety_trips (
 school_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), campus_id uuid NOT NULL,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
 direction text NOT NULL CHECK(direction IN ('INBOUND','OUTBOUND')),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, active boolean NOT NULL DEFAULT true,
 CHECK(ends_at>starts_at), PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,campus_id) REFERENCES campuses(school_id,id)
);
CREATE TABLE safety_trip_students (
 school_id uuid NOT NULL, trip_id uuid NOT NULL, student_id uuid NOT NULL,
 PRIMARY KEY(school_id,trip_id,student_id),
 FOREIGN KEY(school_id,trip_id) REFERENCES safety_trips(school_id,id),
 FOREIGN KEY(school_id,student_id) REFERENCES students(school_id,id)
);
CREATE TABLE safety_trip_operators (
 school_id uuid NOT NULL, trip_id uuid NOT NULL, user_id uuid NOT NULL,
 PRIMARY KEY(school_id,trip_id,user_id),
 FOREIGN KEY(school_id,trip_id) REFERENCES safety_trips(school_id,id),
 FOREIGN KEY(school_id,user_id) REFERENCES user_accounts(school_id,id)
);
CREATE TABLE safety_guardian_controls (
 school_id uuid NOT NULL, student_id uuid NOT NULL, guardian_id uuid NOT NULL,
 history_allowed boolean NOT NULL DEFAULT false,
 verified_phone text, phone_verified_at timestamptz, reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 CHECK((verified_phone IS NULL)=(phone_verified_at IS NULL)),
 PRIMARY KEY(school_id,student_id,guardian_id),
 FOREIGN KEY(school_id,student_id,guardian_id) REFERENCES student_guardians(school_id,student_id,guardian_id),
 FOREIGN KEY(school_id,reviewed_by) REFERENCES user_accounts(school_id,id)
);
COMMENT ON COLUMN safety_guardian_controls.verified_phone IS 'Exact verified contact value; must still match guardian phone and consent when queueing or sending.';

CREATE TABLE safety_handoffs (
 school_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 student_id uuid NOT NULL, trip_id uuid NOT NULL, confirmed_by uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('BUS_TO_CAMPUS','CAMPUS_TO_BUS')),
 expected_version integer NOT NULL CHECK(expected_version>0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,student_id) REFERENCES students(school_id,id),
 FOREIGN KEY(school_id,trip_id) REFERENCES safety_trips(school_id,id),
 FOREIGN KEY(school_id,confirmed_by) REFERENCES user_accounts(school_id,id)
);
CREATE TABLE safety_departure_approvals (
 school_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 student_id uuid NOT NULL, campus_id uuid NOT NULL, approved_by uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('GATE_RELEASE','CAMPUS_TO_BUS')),
 expected_version integer NOT NULL CHECK(expected_version>0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,student_id) REFERENCES students(school_id,id),
 FOREIGN KEY(school_id,campus_id) REFERENCES campuses(school_id,id),
 FOREIGN KEY(school_id,approved_by) REFERENCES user_accounts(school_id,id)
);
CREATE TABLE safety_events (
 school_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 student_id uuid NOT NULL, campus_id uuid NOT NULL, actor_id uuid NOT NULL,
 request_id uuid NOT NULL, request_fingerprint text NOT NULL CHECK(length(request_fingerprint)=64),
 action text NOT NULL CHECK(action IN ('GATE_IN','BUS_PICKUP','BUS_TO_CAMPUS','CAMPUS_TO_BUS','GATE_RELEASE','BUS_RELEASE')),
 prior_state text NOT NULL CHECK(prior_state IN ('UNKNOWN','GUARDIAN','BUS_INBOUND','CAMPUS','BUS_OUTBOUND')),
 state text NOT NULL CHECK(state IN ('GUARDIAN','BUS_INBOUND','CAMPUS','BUS_OUTBOUND')),
 version integer NOT NULL CHECK(version>0), recorded_at timestamptz NOT NULL,
 trip_id uuid, guardian_id uuid, handoff_id uuid, departure_approval_id uuid,
 PRIMARY KEY(school_id,id), UNIQUE(school_id,student_id,version), UNIQUE(school_id,actor_id,request_id),
 UNIQUE(school_id,handoff_id), UNIQUE(school_id,departure_approval_id),
 FOREIGN KEY(school_id,student_id) REFERENCES students(school_id,id),
 FOREIGN KEY(school_id,campus_id) REFERENCES campuses(school_id,id),
 FOREIGN KEY(school_id,actor_id) REFERENCES user_accounts(school_id,id),
 FOREIGN KEY(school_id,trip_id) REFERENCES safety_trips(school_id,id),
 FOREIGN KEY(school_id,student_id,guardian_id) REFERENCES student_guardians(school_id,student_id,guardian_id),
 FOREIGN KEY(school_id,handoff_id) REFERENCES safety_handoffs(school_id,id),
 FOREIGN KEY(school_id,departure_approval_id) REFERENCES safety_departure_approvals(school_id,id),
 CHECK ((guardian_id IS NOT NULL) = (action IN ('GATE_RELEASE','BUS_RELEASE'))),
 CHECK ((trip_id IS NOT NULL) = (action IN ('BUS_PICKUP','BUS_TO_CAMPUS','CAMPUS_TO_BUS','BUS_RELEASE'))),
 CHECK ((handoff_id IS NOT NULL) = (action IN ('BUS_TO_CAMPUS','CAMPUS_TO_BUS'))),
 CHECK ((departure_approval_id IS NOT NULL) = (action IN ('GATE_RELEASE','CAMPUS_TO_BUS'))),
 CHECK ((action='GATE_IN' AND prior_state IN ('UNKNOWN','GUARDIAN') AND state='CAMPUS') OR
        (action='BUS_PICKUP' AND prior_state IN ('UNKNOWN','GUARDIAN') AND state='BUS_INBOUND') OR
        (action='BUS_TO_CAMPUS' AND prior_state='BUS_INBOUND' AND state='CAMPUS') OR
        (action='CAMPUS_TO_BUS' AND prior_state='CAMPUS' AND state='BUS_OUTBOUND') OR
        (action='GATE_RELEASE' AND prior_state='CAMPUS' AND state='GUARDIAN') OR
        (action='BUS_RELEASE' AND prior_state='BUS_OUTBOUND' AND state='GUARDIAN'))
);
CREATE INDEX safety_events_latest ON safety_events(school_id,student_id,version DESC);
CREATE TABLE safety_sms_outbox (
 school_id uuid NOT NULL, event_id uuid NOT NULL, guardian_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK(status IN ('PENDING_REVIEW','CANCELLED','ACCEPTED','DELIVERED','FAILED')),
 queued_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,event_id,guardian_id),
 FOREIGN KEY(school_id,event_id) REFERENCES safety_events(school_id,id),
 FOREIGN KEY(school_id,guardian_id) REFERENCES guardians(school_id,id)
);
-- Do not grant event deletion/update or any delivery status write. No SMS worker in this migration.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['safety_trips','safety_trip_students','safety_trip_operators',
 'safety_guardian_controls','safety_handoffs','safety_departure_approvals','safety_events','safety_sms_outbox']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_school_scope ON %I USING (school_id=app.current_school_id()) WITH CHECK (school_id=app.current_school_id())',t);
  EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC,redeemer_runtime',t);
 END LOOP;
END $$;
GRANT SELECT ON safety_trips,safety_trip_students,safety_trip_operators,safety_guardian_controls TO redeemer_runtime;
GRANT SELECT,INSERT ON safety_handoffs,safety_departure_approvals,safety_events,safety_sms_outbox TO redeemer_runtime;
