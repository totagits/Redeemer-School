// Pure supervision policy. Inputs must be loaded and verified by the server;
// NEVER construct authorization facts from a request body or client cache.
export const State = Object.freeze({
  UNKNOWN: 'UNKNOWN', GUARDIAN: 'GUARDIAN', BUS_INBOUND: 'BUS_INBOUND',
  CAMPUS: 'CAMPUS', BUS_OUTBOUND: 'BUS_OUTBOUND',
});
export const Event = Object.freeze({
  GATE_IN: 'GATE_IN', BUS_PICKUP: 'BUS_PICKUP', BUS_TO_CAMPUS: 'BUS_TO_CAMPUS',
  CAMPUS_TO_BUS: 'CAMPUS_TO_BUS', GATE_RELEASE: 'GATE_RELEASE', BUS_RELEASE: 'BUS_RELEASE',
});
export class SafetyPolicyError extends Error {
  constructor(code, message) { super(message); this.name = 'SafetyPolicyError'; this.code = code; }
}
const fail = (code, message) => { throw new SafetyPolicyError(code, message); };
const rules = {
  GATE_IN: { role: 'SECURITY_OFFICER', from: ['UNKNOWN','GUARDIAN'], to: State.CAMPUS },
  BUS_PICKUP: { role: 'BUS_OPERATOR', from: ['UNKNOWN','GUARDIAN'], to: State.BUS_INBOUND, bus: true, direction:'INBOUND' },
  BUS_TO_CAMPUS: { role: 'SECURITY_OFFICER', from: ['BUS_INBOUND'], to: State.CAMPUS, bus: true, direction:'INBOUND', handoff: true },
  CAMPUS_TO_BUS: { role: 'BUS_OPERATOR', from: ['CAMPUS'], to: State.BUS_OUTBOUND, bus: true, direction:'OUTBOUND', handoff: true, departure: true },
  GATE_RELEASE: { role: 'SECURITY_OFFICER', from: ['CAMPUS'], to: State.GUARDIAN, pickup: true, departure: true },
  BUS_RELEASE: { role: 'BUS_OPERATOR', from: ['BUS_OUTBOUND'], to: State.GUARDIAN, bus: true, direction:'OUTBOUND', pickup: true },
};
export function decideSupervision({ action, current, actor, student, verification, trip, pickup, handoff, departure, now }) {
  const rule = Object.hasOwn(rules, action) ? rules[action] : null;
  if (!rule) fail('INVALID_EVENT', 'Unknown supervision event.');
  if (!actor?.id || !student?.id || actor.schoolId !== student.schoolId || !student.schoolId ||
      !actor.campusId || actor.campusId !== student.campusId || student.status !== 'ACTIVE')
    fail('SCOPE_DENIED', 'Active learner within the assigned campus required.');
  if (!Array.isArray(actor.roles) || !actor.roles.includes(rule.role) || !actor.permissions?.includes('safety.scan'))
    fail('ROLE_DENIED', 'This role cannot record the requested event.');
  if (!verification?.valid || verification.studentId !== student.id ||
      verification.schoolId !== student.schoolId || verification.identityMatched !== true)
    fail('ID_UNVERIFIED', 'Verify the active signed credential and visually match the student.');
  if (!Number.isFinite(now)) fail('INVALID_CLOCK', 'Trusted server time is required.');
  const prior = current?.state ?? State.UNKNOWN;
  if (current && (current.schoolId !== student.schoolId || current.studentId !== student.id ||
      current.campusId !== student.campusId || !Number.isSafeInteger(current.version) || current.version < 1 ||
      !Number.isFinite(current.recordedAt) || current.recordedAt > now))
    fail('STATE_SCOPE', 'Previous event is invalid or belongs to another learner.');
  if (!rule.from.includes(prior)) fail('INVALID_TRANSITION', 'Scan conflicts with the last verified supervision event.');
  if (rule.bus) {
    if (!trip?.id || trip.schoolId !== student.schoolId || trip.campusId !== student.campusId ||
        trip.direction !== rule.direction || trip.active !== true || trip.studentAssigned !== true ||
        (rule.role === 'BUS_OPERATOR' && trip.operatorAssigned !== true))
      fail('TRIP_DENIED', 'Active assigned trip with the correct direction is required.');
    if (prior.startsWith('BUS_') && current.tripId !== trip.id)
      fail('TRIP_CONFLICT', 'Student belongs to another active trip.');
  }
  if (rule.handoff && (!handoff?.id || handoff.verified !== true ||
      handoff.schoolId !== student.schoolId || handoff.studentId !== student.id ||
      handoff.tripId !== trip.id || handoff.action !== action ||
      handoff.confirmedBy === actor.id || !handoff.confirmedBy ||
      !Number.isFinite(handoff.expiresAt) || handoff.expiresAt <= now))
    fail('HANDOFF_REQUIRED', 'A separate authorized school/bus handover confirmation is required.');
  if (rule.departure && (departure?.scheduleVerified !== true ||
      (departure.earlyDeparture !== false && !(departure.approved === true && departure.approvalId))))
    fail('DEPARTURE_APPROVAL', 'Verify the dismissal schedule or obtain early departure approval.');
  if (rule.pickup && (!pickup?.guardianId || pickup.schoolId !== student.schoolId ||
      pickup.studentId !== student.id || pickup.active !== true || pickup.authorized !== true ||
      pickup.identityMatched !== true))
    fail('PICKUP_DENIED', 'Verify the identity of an active authorized guardian before release.');
  return Object.freeze({
    schoolId: student.schoolId, studentId: student.id, campusId: student.campusId,
    actorId: actor.id, action, priorState: prior, state: rule.to,
    version: (current?.version ?? 0) + 1, recordedAt: now,
    tripId: rule.bus ? trip.id : null,
    guardianId: rule.pickup ? pickup.guardianId : null,
    handoffId: rule.handoff ? handoff.id : null,
    departureApprovalId: rule.departure && departure.earlyDeparture !== false ? departure.approvalId : null
  });
}
// Only consented, active, linked guardians with verified phone numbers qualify.
// No provider call here: callers create an outbox row in the event transaction.
export function selectSmsRecipients(event, guardians) {
  const recipients = new Set();
  for (const g of guardians ?? []) {
    if (g.schoolId !== event.schoolId || g.studentId !== event.studentId ||
        g.active !== true || g.linked !== true || g.communicationConsent !== true ||
        g.smsEnabled !== true || g.smsConsent !== 'GRANTED' || g.phoneVerified !== true ||
        !g.guardianId) continue;
    recipients.add(g.guardianId);
  }
  return [...recipients];
}
export function mayReplayOffline({ observedAt, now, expectedVersion, currentVersion, onlineVerified }) {
  // Offline capture is not a release authorization. Explicit reviews are needed
  // for late, conflicting, or unverified queued observations.
  return Number.isFinite(observedAt) && Number.isFinite(now) && observedAt <= now &&
    now - observedAt <= 5 * 60 * 1000 && Number.isSafeInteger(expectedVersion) &&
    expectedVersion >= 0 && expectedVersion === currentVersion && onlineVerified === true;
}

