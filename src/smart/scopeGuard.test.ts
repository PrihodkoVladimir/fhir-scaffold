// jose is ESM-only; mock it so ts-jest (CommonJS) can load smartAuth.ts
jest.mock('jose', () => ({
  jwtVerify: jest.fn(),
  createRemoteJWKSet: jest.fn(),
}));

import { enforceScope } from './scopeGuard';
import type { SmartContext } from './scopes';
import type { CompartmentChecker, CompartmentResult } from '../fhir';

function makeChecker(
  inCompartment = true,
  accessResult: CompartmentResult = 'allowed',
): CompartmentChecker {
  return {
    isCompartmentResource: jest.fn().mockReturnValue(inCompartment),
    getSearchFilter: jest.fn().mockImplementation((resourceType: string, patientId: string) => ({
      param: resourceType === 'Patient' ? '_id' : 'subject',
      value: resourceType === 'Patient' ? patientId : `Patient/${patientId}`,
    })),
    checkAccess: jest.fn().mockResolvedValue(accessResult),
  };
}

function makeReq(query: Record<string, string> = {}, params: Record<string, string> = {}) {
  return { query, params };
}

const okResult = { status: 200, body: { resourceType: 'Patient' } };

// ── No OIDC (no smartContext) ─────────────────────────────────────────────────

describe('enforceScope — no OIDC', () => {
  it('returns null when smartContext is undefined', async () => {
    const checker = makeChecker();
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'read' },
      undefined,
      checker,
      makeReq(),
    );
    expect(result).toBeNull();
  });

  it('returns null when target is null', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['system/*.*'] };
    const checker = makeChecker();
    const result = await enforceScope(null, ctx, checker, makeReq());
    expect(result).toBeNull();
  });
});

// ── Scope enforcement ─────────────────────────────────────────────────────────

describe('enforceScope — scope enforcement', () => {
  it('returns null when patient/*.read scope allows read', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/*.read'], patientId: 'p1' };
    const checker = makeChecker(true, 'allowed');
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'read', id: 'p1' },
      ctx,
      checker,
      makeReq({}, { id: 'p1' }),
    );
    expect(result).toBeNull();
  });

  it('returns 403 when scope is read-only but operation is write', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/Patient.read'] };
    const checker = makeChecker();
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'write' },
      ctx,
      checker,
      makeReq(),
    );
    expect(result?.status).toBe(403);
  });

  it('returns 403 when resource type not in scope', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/Patient.read'] };
    const checker = makeChecker();
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Observation', operation: 'read' },
      ctx,
      checker,
      makeReq(),
    );
    expect(result?.status).toBe(403);
  });

  it('returns null with system/*.* wildcard', async () => {
    const ctx: SmartContext = { sub: 'svc', scopes: ['system/*.*'] };
    const checker = makeChecker();
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Observation', operation: 'write', id: 'obs1' },
      ctx,
      checker,
      makeReq({}, { id: 'obs1' }),
    );
    expect(result).toBeNull();
  });
});

// ── Patient compartment — search ──────────────────────────────────────────────

describe('enforceScope — patient compartment search filtering', () => {
  it('adds _id filter on Patient search for patient-scoped token', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/*.read'], patientId: 'p1' };
    const checker = makeChecker(true, 'allowed');
    const req = makeReq();
    await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'read' },
      ctx,
      checker,
      req,
    );
    expect(req.query['_id']).toBe('p1');
  });

  it('adds subject filter on Observation search for patient-scoped token', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/*.read'], patientId: 'p1' };
    const checker = makeChecker(true, 'allowed');
    const req = makeReq();
    await enforceScope(
      { kind: 'resource', resourceType: 'Observation', operation: 'read' },
      ctx,
      checker,
      req,
    );
    expect(req.query['subject']).toBe('Patient/p1');
  });

  it('does not apply patient filter for user-scoped token', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['user/*.read'], patientId: 'p1' };
    const checker = makeChecker();
    const req = makeReq();
    await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'read' },
      ctx,
      checker,
      req,
    );
    expect(req.query['_id']).toBeUndefined();
  });

  it('returns 403 for patient-scoped access to resource not in compartment', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/*.read'], patientId: 'p1' };
    const checker = makeChecker(false);
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Organization', operation: 'read' },
      ctx,
      checker,
      makeReq(),
    );
    expect(result?.status).toBe(403);
  });
});

// ── Patient compartment — direct by ID ────────────────────────────────────────

describe('enforceScope — patient compartment by ID', () => {
  it('returns null when Patient id matches (checkAccess = allowed)', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/Patient.read'], patientId: 'p1' };
    const checker = makeChecker(true, 'allowed');
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'read', id: 'p1' },
      ctx,
      checker,
      makeReq({}, { id: 'p1' }),
    );
    expect(result).toBeNull();
  });

  it('returns 403 when checkAccess returns denied', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/Patient.read'], patientId: 'p1' };
    const checker = makeChecker(true, 'denied');
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Patient', operation: 'read', id: 'other' },
      ctx,
      checker,
      makeReq({}, { id: 'other' }),
    );
    expect(result?.status).toBe(403);
  });

  it('returns null when checkAccess returns not-found (lets handler produce 404)', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/*.read'], patientId: 'p1' };
    const checker = makeChecker(true, 'not-found');
    const result = await enforceScope(
      { kind: 'resource', resourceType: 'Observation', operation: 'read', id: 'missing' },
      ctx,
      checker,
      makeReq({}, { id: 'missing' }),
    );
    expect(result).toBeNull();
  });
});

// ── Transaction scope ─────────────────────────────────────────────────────────

describe('enforceScope — transaction', () => {
  it('returns null when no smartContext', async () => {
    const checker = makeChecker();
    const result = await enforceScope({ kind: 'transaction' }, undefined, checker, makeReq());
    expect(result).toBeNull();
  });

  it('returns null for system/*.* write scope', async () => {
    const ctx: SmartContext = { sub: 'svc', scopes: ['system/*.*'] };
    const checker = makeChecker();
    const result = await enforceScope({ kind: 'transaction' }, ctx, checker, makeReq());
    expect(result).toBeNull();
  });

  it('returns null for specific system write scopes', async () => {
    const ctx: SmartContext = { sub: 'svc', scopes: ['system/Patient.write', 'system/Observation.write'] };
    const checker = makeChecker();
    const result = await enforceScope({ kind: 'transaction' }, ctx, checker, makeReq());
    expect(result).toBeNull();
  });

  it('returns 403 for patient-scoped tokens', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['patient/*.*'], patientId: 'p1' };
    const checker = makeChecker();
    const result = await enforceScope({ kind: 'transaction' }, ctx, checker, makeReq());
    expect(result?.status).toBe(403);
  });

  it('returns 403 when only read scope is present', async () => {
    const ctx: SmartContext = { sub: 'u1', scopes: ['system/*.read'] };
    const checker = makeChecker();
    const result = await enforceScope({ kind: 'transaction' }, ctx, checker, makeReq());
    expect(result?.status).toBe(403);
  });
});
