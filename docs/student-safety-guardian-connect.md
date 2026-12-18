# TOTAG EduERP Student Safety & Guardian Connect — SC-01
Status: SC-02/03/04/05 integration draft, isolated feature branch. Do not merge, migrate, or deploy
until database-backed authorization, camera/browser integration, and safeguarding
acceptance gates are complete. Public demo and production are unchanged.

## Existing assets verified against production/redeemer-release-1
- Digital ID: `RIA1.<credential UUID>.<HMAC>`, school-bound, revocable and expiring.
  Existing verifier checks signatures and active students, but uses a broad students.read
  permission. Reuse its cryptographic checks via a shared internal helper rather than
  giving gate or bus staff broad student access.
- Existing bundled jsQR decoder: works without new camera-decoding dependencies.
- Existing `student_guardians.authorized_pickup`, guardian active status, communication
  consent, and `communication_preferences` SMS channel. No evidence of verified-phone
  or guardian pickup authentication mechanism in the inspected schema; implement them.
- Existing `server/sms.js` supports configured Orange, MTN or HTTPS gateway; no live
  provider readiness or delivery is established by source review.

## Implemented in this branch
- Pure policy engine and tests for campus entry, bus boarding, school-to-bus and
  bus-to-school handoffs, verified guardian release, duplicate/inconsistent state,
  role and school/campus/trip scope, early departure approval, consent filters,
  and time/version checks for offline observations.
- Standalone rear-camera scanner, bundled QR decoder fallback, manual signed
  token entry, and camera shutdown. It is not a standalone access-control system.
  No footage is retained or sent from the scanner.

## Integration draft added
- Migration 118: dedicated roles, trip assignments, guardian verification controls,
  immutable supervision event log with per-student version and request deduplication,
  handover/approval evidence, and unsent notification outbox, all with forced RLS.
- Opt-in /api/student-safety API and mobile staff / guardian history workspaces.
  Existing signed credential is reverified in each request, campus scope is required;
  bus staff must be assigned to active trip and child. Physical photo comparison is
  explicitly attested, and release requires active pickup authorization and adult
  identity attestation. Every campus departure conservatively needs distinct manager
  approval in this startup version; handoff references expire and are single-use via
  event uniqueness constraints. SMS is only queued for review, not sent.
- Account campus assignments, trip rosters and guardian controls must be provisioned
  by authorized school administrators in staging before these workflows can be used.
  Self-service configuration, phone verification, SMS dispatch/receipts, offline
  reconciliation, and real-device and API integration acceptance are outstanding.
- API is mounted only when STUDENT_SAFETY_ENABLE=true. Do not enable on production.
  Keep this setting absent from production and public demo until verified.

## Required before any live operation (SC-02–07)
1. Create tenant-scoped migrations, immutable supervision event log, per-student
   versioned state, route/trip and pupil assignments, handoff and guardian pickup
   verification, departure approvals, phone verification and idempotent SMS outbox.
   Use RLS with forced tenant policies and narrowly scoped roles. Do not grant
   arbitrary access to student or guardian records. Do not alter attendance history.
2. Add authenticated CSRF-protected API. Derive actor, school, campus and role
   from session; never accept authorization facts from request. Revalidate
   credential and enrollment in transaction; lock student/current state,
   deduplicate by (school, actor, request ID), check exact payload match for
   idempotency, consume one-time handoff/approval evidence, insert event and
   guardian outbox atomically. Use server time; never trust device clock.
   Verify pickup through active guardian linkage, explicit pickup authorization
   and physical ID or properly secured one-time verification. No release just
   because a student ID scans. Denied requests reveal no unrelated learner PII.
3. Security portal: installable camera-first mobile workflow with explicit scan
   action and visual verification, campus scope, pending review and authorized
   release. Bus portal: assigned route/learner only, separate boarding and alighting,
   stationary driver/attendant use and handover confirmation. Confirm workflow
   doesn't create duplicate custody events. Show last recorded event, not inferred
   or guaranteed physical whereabouts. No continuous location tracking.
4. Guardian portal: linked-child supervision events only; verify contact,
   active relationship, consent and school safeguarding restrictions. Build SMS
   from generic templates with minimal data; queue, retry with backoff, reconcile
   provider IDs and delivery receipts; never claim delivered on send acceptance.
   Recheck guardian consent and phone before dispatch. Test with simulated outbox
   first, then approved test numbers on both networks. TextBee requires a verified
   gateway adapter and dedicated credentials; no secrets in client code.
5. Offline work: capture pending, non-sensitive observations only on authorized
   devices. Store minimum data with expiration and clear on sign-out; protect
   from cross-user replay. Server revalidates each observation and version.
   Stale/conflicting scans require staff reconciliation; offline pickup cannot
   authorize release or trigger notifications. Follow school manual fallback.
6. Add demo-only synthetic roles and records in isolated demo branch after
   approval; no live API, SMS, real child data or credentials. Include reset.
7. Browser acceptance on Android and iOS: camera permission denied, device
   rotation, low light, camera release on navigation, invalid/revoked QR,
   duplicate scans, conflicting/offline scans, unauthorized pickup, route
   assignment, revoked consent, safe parent visibility and SMS delivery states.
   Run PostgreSQL migration/rollback, multi-tenant isolation, concurrent scans,
   CSRF/role and credential regression tests. Review with school safeguarding
   lead and confirm consent/retention procedures. Deploy to separate staging
   DB, then production only after approval.
8. Premium hardware adapter (later): RFID/NFC reader events must pass same
   authenticated server policy and identity checks. No hardware purchase needed
   for phone-based initial release.

## Acceptance boundary
The pure policy tests do not prove actual database security, camera support or
notification delivery. Until SC-02–07 are completed, the module is not a
production student supervision system and must not be promoted as deployed.

## TextBee safety SMS integration
Migration 119 adds dispatch claims, bounded retries and delivery metadata. SMS is
disabled unless both STUDENT_SAFETY_ENABLE=true and STUDENT_SAFETY_SMS_LIVE=true
are explicitly enabled. Configure STUDENT_SAFETY_SMS_SCHOOL_ID with the one
approved school UUID and TEXTBEE_API_KEY / TEXTBEE_DEVICE_ID as protected server
environment variables; never in Vite variables, source, demo, logs, or screenshots.
Device ID must be the explicitly approved school gateway phone. The worker uses
the existing runtime database role, checks tenant and consent at dispatch,
respects quiet hours, expires stale safety notices, uses provider idempotency
and a payload fingerprint, and separately tracks acceptance, carrier-sent and
confirmed delivery. It does not transmit student names or route information.
Provider requests use a fixed HTTPS origin. No live provider is required for CI.
Only activate the live flag in an isolated staging database with synthetic
learners and an explicitly authorized adult test number; verify actual receipt
and provider status before approving production contacts. Never copy production
student data or gateway credentials into public demo or repository.
Reference: https://textbee.dev/docs/sending-sms/sending-sms and
https://textbee.dev/docs/sending-sms/delivery-status .

Operational RIA release: safety migrations are numbered 118/119 to follow the deployed 117 migration. The operational release retains the pinned site-readiness baseline. Live SMS remains disabled until the school has a campus, assigned role accounts, verified guardian consent and operational acceptance.
