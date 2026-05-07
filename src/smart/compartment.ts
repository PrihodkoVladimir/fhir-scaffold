import { type CompartmentChecker, type FhirResult, forbidden } from '../fhir';

export async function applyPatientScope(
  checker: CompartmentChecker,
  req: { query: Record<string, string>; params: Record<string, string> },
  resourceType: string,
  patientId: string,
): Promise<FhirResult | null> {
  if (!checker.isCompartmentResource(resourceType)) {
    return forbidden(`Patient-scoped access to ${resourceType} is not permitted`);
  }

  if (!req.params.id) {
    const { param, value } = checker.getSearchFilter(resourceType, patientId);
    req.query[param] = value;
    return null;
  }

  const result = await checker.checkAccess(resourceType, req.params.id, patientId);
  if (result === 'not-found') {
    return null;
  }
  if (result === 'denied') {
    return forbidden(`Access to ${resourceType}/${req.params.id} is not permitted with this token`);
  }
  return null;
}
