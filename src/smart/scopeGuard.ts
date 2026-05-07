import { type FhirScope, type SmartContext, parseScope, hasScope, scopeContext } from './scopes';
import { type CompartmentChecker, type FhirResult, forbidden } from '../fhir';
import { applyPatientScope } from './compartment';

export type FhirTarget =
  | { kind: 'transaction' }
  | { kind: 'resource'; resourceType: string; operation: 'read' | 'write'; id?: string };

function enforceTransactionScope(scopes: FhirScope[]): FhirResult | null {
  const isPatientScoped = scopes.some((s) => parseScope(s)?.prefix === 'patient');
  if (isPatientScoped) {
    return forbidden('Patient-scoped tokens may not execute transactions');
  }
  const hasWriteScope = scopes.some((s) => {
    const p = parseScope(s);
    return p !== null && (p.scopeOp === 'write' || p.scopeOp === '*');
  });
  if (!hasWriteScope) {
    return forbidden('Insufficient scope: transaction requires write access');
  }
  return null;
}

export async function enforceScope(
  target: FhirTarget | null,
  ctx: SmartContext | undefined,
  checker: CompartmentChecker,
  req: { query: Record<string, string>; params: Record<string, string> },
): Promise<FhirResult | null> {
  if (ctx === undefined) {
    return null;
  }
  if (target === null) {
    return null;
  }

  if (target.kind === 'transaction') {
    return enforceTransactionScope(ctx.scopes);
  }

  const { resourceType, operation, id } = target;
  if (!hasScope(ctx.scopes, resourceType, operation)) {
    return forbidden(`Insufficient scope: ${operation} on ${resourceType} is not permitted`);
  }

  if (scopeContext(ctx.scopes, resourceType, operation) === 'patient' && ctx.patientId) {
    const reqForCompartment = { query: req.query, params: id ? { id } : req.params };
    return applyPatientScope(checker, reqForCompartment, resourceType, ctx.patientId);
  }

  return null;
}
