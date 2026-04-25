export type DomainError =
  | { type: 'ResourceNotFound'; resourceType: string; id: string }
  | { type: 'ResourceVersionConflict'; resourceType: string; id: string; expected: string; actual: string }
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

export function processingError(message: string): DomainError {
  return { type: 'ProcessingError', message };
}
