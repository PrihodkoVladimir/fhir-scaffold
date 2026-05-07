// jose is ESM-only; mock it so ts-jest (CommonJS) can load smartAuth.ts
jest.mock('jose', () => ({
  jwtVerify: jest.fn(),
  createRemoteJWKSet: jest.fn(),
}));

import { jwtVerify } from 'jose';
import { makeSmartAuthHook } from './smartAuth';
import type { JWTVerifyGetKey } from 'jose';

const mockJwtVerify = jwtVerify as jest.Mock;

const TEST_ISSUER = 'https://auth.example.com';
const TEST_AUDIENCE = 'https://fhir.example.com/fhir';
const TEST_OPTIONS = { issuer: TEST_ISSUER, audience: TEST_AUDIENCE };

function makeReply() {
  return {
    _status: 0,
    _body: undefined as unknown,
    _headers: {} as Record<string, string>,
    status: jest.fn().mockReturnThis(),
    header: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
  };
}

type MockReply = ReturnType<typeof makeReply>;

describe('makeSmartAuthHook', () => {
  const dummyKeySet = jest.fn() as unknown as JWTVerifyGetKey;

  beforeEach(() => {
    mockJwtVerify.mockReset();
  });

  it('populates smartContext on a valid RS256 token', async () => {
    mockJwtVerify.mockResolvedValue({
      payload: {
        sub: 'user-123',
        scope: 'patient/Patient.read patient/Observation.read',
        patient: 'pat-456',
      },
    });

    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = {
      headers: { authorization: 'Bearer valid.token.here' },
      smartContext: undefined as unknown,
    };
    const reply = makeReply() as unknown as Parameters<typeof hook>[1];

    await hook(req as Parameters<typeof hook>[0], reply);

    const ctx = (req as { smartContext: unknown }).smartContext as {
      sub: string; scopes: string[]; patientId: string;
    };
    expect(ctx.sub).toBe('user-123');
    expect(ctx.scopes).toEqual(['patient/Patient.read', 'patient/Observation.read']);
    expect(ctx.patientId).toBe('pat-456');
  });

  it('returns 401 when Authorization header is missing', async () => {
    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = { headers: {} } as Parameters<typeof hook>[0];
    const reply = makeReply();

    await hook(req, reply as unknown as Parameters<typeof hook>[1]);

    expect(reply.status).toHaveBeenCalledWith(401);
    expect(reply.header).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer realm="fhir"');
    expect(mockJwtVerify).not.toHaveBeenCalled();
  });

  it('returns 401 when Authorization header is not Bearer', async () => {
    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = { headers: { authorization: 'Basic dXNlcjpwYXNz' } } as Parameters<typeof hook>[0];
    const reply = makeReply();

    await hook(req, reply as unknown as Parameters<typeof hook>[1]);

    expect(reply.status).toHaveBeenCalledWith(401);
    expect(mockJwtVerify).not.toHaveBeenCalled();
  });

  it('returns 401 with invalid_token error when token verification fails', async () => {
    mockJwtVerify.mockRejectedValue(new Error('JWTExpired'));

    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = {
      headers: { authorization: 'Bearer expired.token.here' },
    } as Parameters<typeof hook>[0];
    const reply = makeReply();

    await hook(req, reply as unknown as Parameters<typeof hook>[1]);

    expect(reply.status).toHaveBeenCalledWith(401);
    expect(reply.header).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer realm="fhir", error="invalid_token"',
    );
  });

  it('passes issuer, audience and RS256 algorithm to jwtVerify', async () => {
    mockJwtVerify.mockResolvedValue({
      payload: { sub: 'u1', scope: 'system/*.*' },
    });

    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = {
      headers: { authorization: 'Bearer some.token' },
      smartContext: undefined,
    } as Parameters<typeof hook>[0];

    await hook(req, makeReply() as unknown as Parameters<typeof hook>[1]);

    expect(mockJwtVerify).toHaveBeenCalledWith(
      'some.token',
      dummyKeySet,
      { algorithms: ['RS256'], issuer: TEST_ISSUER, audience: TEST_AUDIENCE },
    );
  });

  it('returns 401 when payload is missing sub', async () => {
    mockJwtVerify.mockResolvedValue({
      payload: { scope: 'system/*.*' },
    });

    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = {
      headers: { authorization: 'Bearer some.token' },
      smartContext: undefined,
    } as Parameters<typeof hook>[0];
    const reply = makeReply();

    await hook(req, reply as unknown as Parameters<typeof hook>[1]);

    expect(reply.status).toHaveBeenCalledWith(401);
    expect(reply.header).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer realm="fhir", error="invalid_token"',
    );
  });

  it('accepts a valid token with empty scope', async () => {
    mockJwtVerify.mockResolvedValue({
      payload: { sub: 'u1' },
    });

    const hook = makeSmartAuthHook(dummyKeySet, TEST_OPTIONS);
    const req = {
      headers: { authorization: 'Bearer some.token' },
      smartContext: undefined as unknown,
    } as Parameters<typeof hook>[0];
    const reply = makeReply();

    await hook(req, reply as unknown as Parameters<typeof hook>[1]);

    expect(reply.status).not.toHaveBeenCalled();
    const ctx = (req as { smartContext: { scopes: string[] } }).smartContext;
    expect(ctx.scopes).toEqual([]);
  });
});
