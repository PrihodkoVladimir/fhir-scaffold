jest.mock('jose', () => ({ jwtVerify: jest.fn(), createRemoteJWKSet: jest.fn() }));

import { ok, err } from 'neverthrow';
import { FhirCompartmentChecker } from './compartment';
import type { ResourceStore } from './ResourceStore';
import type { DomainError } from './errors';

function makeStore(resource?: Record<string, unknown>): ResourceStore {
  return {
    read: jest.fn().mockReturnValue(
      resource !== undefined
        ? ok(resource)
        : err({ type: 'ResourceNotFound', resourceType: 'X', id: 'x' } as DomainError),
    ),
  } as unknown as ResourceStore;
}

describe('FhirCompartmentChecker.isCompartmentResource', () => {
  const checker = new FhirCompartmentChecker(makeStore());

  it('returns true for Patient', () => {
    expect(checker.isCompartmentResource('Patient')).toBe(true);
  });

  it('returns true for Observation', () => {
    expect(checker.isCompartmentResource('Observation')).toBe(true);
  });

  it('returns false for Organization', () => {
    expect(checker.isCompartmentResource('Organization')).toBe(false);
  });

  it('returns false for unknown type', () => {
    expect(checker.isCompartmentResource('Foo')).toBe(false);
  });
});

describe('FhirCompartmentChecker.getSearchFilter', () => {
  const checker = new FhirCompartmentChecker(makeStore());

  it('returns _id param for Patient', () => {
    expect(checker.getSearchFilter('Patient', 'p1')).toEqual({ param: '_id', value: 'p1' });
  });

  it('returns subject param with Patient/ prefix for Observation', () => {
    expect(checker.getSearchFilter('Observation', 'p1')).toEqual({ param: 'subject', value: 'Patient/p1' });
  });

  it('returns patient param with Patient/ prefix for AllergyIntolerance', () => {
    expect(checker.getSearchFilter('AllergyIntolerance', 'p1')).toEqual({ param: 'patient', value: 'Patient/p1' });
  });
});

describe('FhirCompartmentChecker.checkAccess — Patient', () => {
  const checker = new FhirCompartmentChecker(makeStore());

  it('returns allowed when id matches patientId', async () => {
    expect(await checker.checkAccess('Patient', 'p1', 'p1')).toBe('allowed');
  });

  it('returns denied when id does not match patientId', async () => {
    expect(await checker.checkAccess('Patient', 'other', 'p1')).toBe('denied');
  });
});

describe('FhirCompartmentChecker.checkAccess — non-Patient resources', () => {
  it('returns allowed when subject reference matches', async () => {
    const obs = { resourceType: 'Observation', id: 'obs1', subject: { reference: 'Patient/p1' } };
    const checker = new FhirCompartmentChecker(makeStore(obs));
    expect(await checker.checkAccess('Observation', 'obs1', 'p1')).toBe('allowed');
  });

  it('returns denied when subject reference does not match', async () => {
    const obs = { resourceType: 'Observation', id: 'obs1', subject: { reference: 'Patient/other' } };
    const checker = new FhirCompartmentChecker(makeStore(obs));
    expect(await checker.checkAccess('Observation', 'obs1', 'p1')).toBe('denied');
  });

  it('returns not-found when store returns error', async () => {
    const checker = new FhirCompartmentChecker(makeStore());
    expect(await checker.checkAccess('Observation', 'missing', 'p1')).toBe('not-found');
  });

  it('returns denied for resource type not in compartment', async () => {
    const checker = new FhirCompartmentChecker(makeStore({ resourceType: 'Organization', id: 'org1' }));
    expect(await checker.checkAccess('Organization', 'org1', 'p1')).toBe('denied');
  });

  it('returns allowed when patient field matches for AllergyIntolerance', async () => {
    const allergy = { resourceType: 'AllergyIntolerance', id: 'a1', patient: { reference: 'Patient/p1' } };
    const checker = new FhirCompartmentChecker(makeStore(allergy));
    expect(await checker.checkAccess('AllergyIntolerance', 'a1', 'p1')).toBe('allowed');
  });
});
