jest.mock('jose', () => ({ jwtVerify: jest.fn(), createRemoteJWKSet: jest.fn() }));

import { parseFhirUrl, createSmartDispatch } from './dispatch';
import type { DispatchFn, DispatchRequest } from './dispatch';
import type { SmartConfig } from './config';
import type { CompartmentChecker } from '../fhir';

const FHIR_BASE = '/fhir';

const SMART_CONFIG: SmartConfig = {
  issuer: 'https://auth.example.com',
  authorization_endpoint: 'https://auth.example.com/authorize',
  token_endpoint: 'https://auth.example.com/token',
  jwks_uri: 'https://auth.example.com/.well-known/jwks.json',
  scopes_supported: ['openid', 'patient/*.read'],
  response_types_supported: ['code'],
  capabilities: ['launch-standalone'],
};

function makeChecker(accessResult: 'allowed' | 'denied' | 'not-found' = 'allowed'): CompartmentChecker {
  return {
    isCompartmentResource: jest.fn().mockReturnValue(true),
    getSearchFilter: jest.fn().mockReturnValue({ param: '_id', value: 'p1' }),
    checkAccess: jest.fn().mockResolvedValue(accessResult),
  };
}

function makeDispatch(result: Awaited<ReturnType<DispatchFn>>): DispatchFn {
  return jest.fn().mockResolvedValue(result);
}

function req(overrides: Partial<DispatchRequest> = {}): DispatchRequest {
  return {
    method: 'GET',
    url: `${FHIR_BASE}/Patient`,
    body: '',
    headers: {},
    ...overrides,
  };
}

// ── parseFhirUrl ──────────────────────────────────────────────────────────────

describe('parseFhirUrl', () => {
  it('returns transaction for empty path', () => {
    expect(parseFhirUrl('POST', '/')).toEqual({ kind: 'transaction' });
  });

  it('returns resource read for GET /Patient', () => {
    expect(parseFhirUrl('GET', '/Patient')).toEqual({
      kind: 'resource',
      resourceType: 'Patient',
      id: undefined,
      operation: 'read',
    });
  });

  it('returns resource read for GET /Patient/123', () => {
    expect(parseFhirUrl('GET', '/Patient/123')).toEqual({
      kind: 'resource',
      resourceType: 'Patient',
      id: '123',
      operation: 'read',
    });
  });

  it('returns resource write for POST /Patient', () => {
    expect(parseFhirUrl('POST', '/Patient')).toEqual({
      kind: 'resource',
      resourceType: 'Patient',
      id: undefined,
      operation: 'write',
    });
  });

  it('returns resource read for GET /Patient/123/_history/1', () => {
    const result = parseFhirUrl('GET', '/Patient/123/_history/1');
    expect(result).toMatchObject({ kind: 'resource', resourceType: 'Patient', id: '123' });
  });

  it('returns null for lowercase path segments', () => {
    expect(parseFhirUrl('GET', '/metadata')).toBeNull();
  });

  it('returns null for .well-known path', () => {
    expect(parseFhirUrl('GET', '/.well-known/smart-configuration')).toBeNull();
  });
});

// ── .well-known short-circuit ─────────────────────────────────────────────────

describe('createSmartDispatch — .well-known short-circuit', () => {
  it('returns smart config without calling fhirDispatch', async () => {
    const fhirDispatch = makeDispatch({ status: 200, body: {} });
    const dispatch = createSmartDispatch(fhirDispatch, makeChecker(), SMART_CONFIG, FHIR_BASE);
    const result = await dispatch(req({ url: `${FHIR_BASE}/.well-known/smart-configuration` }));
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ issuer: SMART_CONFIG.issuer });
    expect(fhirDispatch).not.toHaveBeenCalled();
  });
});

// ── metadata patching ─────────────────────────────────────────────────────────

describe('createSmartDispatch — metadata patching', () => {
  it('patches rest[0].security into CapabilityStatement', async () => {
    const capability = { resourceType: 'CapabilityStatement', rest: [{ mode: 'server' }] };
    const fhirDispatch = makeDispatch({ status: 200, body: capability });
    const dispatch = createSmartDispatch(fhirDispatch, makeChecker(), SMART_CONFIG, FHIR_BASE);
    const result = await dispatch(req({ url: `${FHIR_BASE}/metadata` }));
    const body = result.body as typeof capability & { rest: Array<{ security?: unknown }> };
    expect(body.rest[0].security).toBeDefined();
    expect((body.rest[0].security as { cors: boolean }).cors).toBe(true);
  });

  it('passes through non-200 metadata response without patching', async () => {
    const fhirDispatch = makeDispatch({ status: 404, body: { resourceType: 'OperationOutcome' } });
    const dispatch = createSmartDispatch(fhirDispatch, makeChecker(), SMART_CONFIG, FHIR_BASE);
    const result = await dispatch(req({ url: `${FHIR_BASE}/metadata` }));
    expect(result.status).toBe(404);
  });
});

// ── scope enforcement via dispatch ────────────────────────────────────────────

describe('createSmartDispatch — scope enforcement', () => {
  it('calls fhirDispatch when no smartContext', async () => {
    const fhirDispatch = makeDispatch({ status: 200, body: {} });
    const dispatch = createSmartDispatch(fhirDispatch, makeChecker(), SMART_CONFIG, FHIR_BASE);
    const result = await dispatch(req());
    expect(result.status).toBe(200);
    expect(fhirDispatch).toHaveBeenCalled();
  });

  it('returns 403 when scope is insufficient', async () => {
    const fhirDispatch = makeDispatch({ status: 200, body: {} });
    const checker = makeChecker();
    const dispatch = createSmartDispatch(fhirDispatch, checker, SMART_CONFIG, FHIR_BASE);
    const result = await dispatch(req({
      url: `${FHIR_BASE}/Patient`,
      smartContext: { sub: 'u1', scopes: ['patient/Patient.read'] },
      method: 'POST',
    }));
    expect(result.status).toBe(403);
    expect(fhirDispatch).not.toHaveBeenCalled();
  });

  it('injects compartment filter for patient-scoped search', async () => {
    const fhirDispatch = makeDispatch({ status: 200, body: {} });
    const checker: CompartmentChecker = {
      isCompartmentResource: jest.fn().mockReturnValue(true),
      getSearchFilter: jest.fn().mockReturnValue({ param: '_id', value: 'p1' }),
      checkAccess: jest.fn().mockResolvedValue('allowed'),
    };
    const dispatch = createSmartDispatch(fhirDispatch, checker, SMART_CONFIG, FHIR_BASE);
    await dispatch(req({
      url: `${FHIR_BASE}/Patient`,
      smartContext: { sub: 'u1', scopes: ['patient/*.read'], patientId: 'p1' },
    }));
    const calledUrl = (fhirDispatch as jest.Mock).mock.calls[0][0].url as string;
    expect(calledUrl).toContain('_id=p1');
  });

  it('does not forward smartContext to fhirDispatch', async () => {
    const fhirDispatch = makeDispatch({ status: 200, body: {} });
    const dispatch = createSmartDispatch(fhirDispatch, makeChecker(), SMART_CONFIG, FHIR_BASE);
    await dispatch(req({ smartContext: { sub: 'u1', scopes: ['system/*.*'] } }));
    const calledReq = (fhirDispatch as jest.Mock).mock.calls[0][0];
    expect(calledReq.smartContext).toBeUndefined();
  });
});
