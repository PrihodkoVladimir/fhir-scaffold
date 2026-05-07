import { parseScope, hasScope, scopeContext } from './scopes';

// ── parseScope ────────────────────────────────────────────────────────────────

describe('parseScope', () => {
  it('parses a fully-qualified patient scope', () => {
    expect(parseScope('patient/Patient.read')).toEqual({
      prefix: 'patient',
      scopeType: 'Patient',
      scopeOp: 'read',
    });
  });

  it('parses wildcard resource and op', () => {
    expect(parseScope('system/*.*')).toEqual({
      prefix: 'system',
      scopeType: '*',
      scopeOp: '*',
    });
  });

  it('parses user-scoped write', () => {
    expect(parseScope('user/Observation.write')).toEqual({
      prefix: 'user',
      scopeType: 'Observation',
      scopeOp: 'write',
    });
  });

  it('returns null for a scope without a slash', () => {
    expect(parseScope('openid')).toBeNull();
  });

  it('returns null for an unknown prefix', () => {
    expect(parseScope('admin/Patient.read')).toBeNull();
  });

  it('returns null when resourcePart has no dot', () => {
    expect(parseScope('patient/Patient')).toBeNull();
  });

  it('returns null for an empty string', () => {
    expect(parseScope('')).toBeNull();
  });
});

// ── hasScope ──────────────────────────────────────────────────────────────────

describe('hasScope', () => {
  it('grants read with exact match', () => {
    expect(hasScope(['patient/Patient.read'], 'Patient', 'read')).toBe(true);
  });

  it('grants read with wildcard resource', () => {
    expect(hasScope(['patient/*.read'], 'Patient', 'read')).toBe(true);
  });

  it('grants write with wildcard operation', () => {
    expect(hasScope(['system/Patient.*'], 'Patient', 'write')).toBe(true);
  });

  it('grants both with full wildcard', () => {
    expect(hasScope(['system/*.*'], 'Observation', 'write')).toBe(true);
  });

  it('denies write when only read granted', () => {
    expect(hasScope(['patient/Patient.read'], 'Patient', 'write')).toBe(false);
  });

  it('denies mismatched resource type', () => {
    expect(hasScope(['patient/Patient.read'], 'Observation', 'read')).toBe(false);
  });

  it('denies malformed scope without slash', () => {
    expect(hasScope(['openid', 'profile'], 'Patient', 'read')).toBe(false);
  });

  it('matches against multiple scopes', () => {
    expect(hasScope(['openid', 'patient/Observation.read'], 'Observation', 'read')).toBe(true);
  });
});

// ── scopeContext ──────────────────────────────────────────────────────────────

describe('scopeContext', () => {
  it('returns patient for patient-scoped scope', () => {
    expect(scopeContext(['patient/*.read'], 'Patient', 'read')).toBe('patient');
  });

  it('returns user for user-scoped scope', () => {
    expect(scopeContext(['user/*.read'], 'Patient', 'read')).toBe('user');
  });

  it('returns system for system-scoped scope', () => {
    expect(scopeContext(['system/*.*'], 'Patient', 'write')).toBe('system');
  });

  it('returns null when no matching scope', () => {
    expect(scopeContext(['patient/Patient.read'], 'Patient', 'write')).toBeNull();
  });

  it('returns null for non-SMART scopes', () => {
    expect(scopeContext(['openid', 'profile'], 'Patient', 'read')).toBeNull();
  });
});
