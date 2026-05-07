import { unauthorized, forbidden, badRequest, notFound, conflict, fatal } from './fhirResult';

describe('unauthorized', () => {
  it('returns status 401', () => {
    expect(unauthorized('Missing token').status).toBe(401);
  });

  it('includes WWW-Authenticate header', () => {
    expect(unauthorized('Missing token').headers?.['WWW-Authenticate']).toBe('Bearer realm="fhir"');
  });

  it('returns OperationOutcome body with security code', () => {
    const body = unauthorized('Missing token').body!;
    expect(body.resourceType).toBe('OperationOutcome');
    expect(body.issue[0].code).toBe('security');
    expect(body.issue[0].diagnostics).toBe('Missing token');
  });
});

describe('forbidden', () => {
  it('returns status 403', () => {
    expect(forbidden('Not allowed').status).toBe(403);
  });

  it('returns OperationOutcome body with forbidden code', () => {
    const body = forbidden('Not allowed').body!;
    expect(body.resourceType).toBe('OperationOutcome');
    expect(body.issue[0].code).toBe('forbidden');
    expect(body.issue[0].diagnostics).toBe('Not allowed');
  });
});

describe('existing builders', () => {
  it('badRequest returns 400', () => expect(badRequest('bad').status).toBe(400));
  it('notFound returns 404', () => expect(notFound('missing').status).toBe(404));
  it('conflict returns 409', () => expect(conflict('conflict').status).toBe(409));
  it('fatal returns 500', () => expect(fatal('oops').status).toBe(500));
});
