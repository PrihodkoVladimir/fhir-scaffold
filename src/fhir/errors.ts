export type DomainError =
  | { type: 'ResourceNotFound'; resourceType: string; id: string }
  | { type: 'ResourceVersionConflict'; resourceType: string; id: string; expected: string; actual: string }
  | { type: 'ResourceReferenced'; resourceType: string; id: string; referencedBy: Array<{ resourceType: string; id: string }> }
  | { type: 'ProcessingError'; message: string };

export function resourceNotFound(resourceType: string, id: string): DomainError {
  return { type: 'ResourceNotFound', resourceType, id };
}

export function resourceVersionConflict(
  resourceType: string,
  id: string,
  expected: string,
  actual: string,
): DomainError {
  return { type: 'ResourceVersionConflict', resourceType, id, expected, actual };
}

export function resourceReferenced(
  resourceType: string,
  id: string,
  referencedBy: Array<{ resourceType: string; id: string }>,
): DomainError {
  return { type: 'ResourceReferenced', resourceType, id, referencedBy };
}

export function processingError(message: string): DomainError {
  return { type: 'ProcessingError', message };
}
