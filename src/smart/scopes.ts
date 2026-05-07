export type FhirScope = string;

export interface SmartContext {
  sub: string;
  scopes: FhirScope[];
  patientId?: string;
}

export interface ParsedScope {
  prefix: 'patient' | 'user' | 'system';
  scopeType: string;
  scopeOp: string;
}

export function parseScope(scope: string): ParsedScope | null {
  const [prefix, resourcePart] = scope.split('/');
  if (!resourcePart) {
    return null;
  }
  if (prefix !== 'patient' && prefix !== 'user' && prefix !== 'system') {
    return null;
  }
  const [scopeType, scopeOp] = resourcePart.split('.');
  if (!scopeType || !scopeOp) {
    return null;
  }
  return { prefix: prefix as 'patient' | 'user' | 'system', scopeType, scopeOp };
}

export function hasScope(
  scopes: FhirScope[],
  resourceType: string,
  operation: 'read' | 'write',
): boolean {
  return scopes.some((scope) => {
    const parsed = parseScope(scope);
    if (!parsed) {
      return false;
    }
    const typeMatch = parsed.scopeType === '*' || parsed.scopeType === resourceType;
    const opMatch = parsed.scopeOp === '*' || parsed.scopeOp === operation;
    return typeMatch && opMatch;
  });
}

export function scopeContext(
  scopes: FhirScope[],
  resourceType: string,
  operation: 'read' | 'write',
): 'patient' | 'user' | 'system' | null {
  for (const scope of scopes) {
    const parsed = parseScope(scope);
    if (!parsed) {
      continue;
    }
    const typeMatch = parsed.scopeType === '*' || parsed.scopeType === resourceType;
    const opMatch = parsed.scopeOp === '*' || parsed.scopeOp === operation;
    if (typeMatch && opMatch) {
      return parsed.prefix;
    }
  }
  return null;
}
