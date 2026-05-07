import type * as fhir4 from 'fhir/r4';
import { type DomainError } from './errors';

export interface FhirResult<T = fhir4.Resource> {
  status: number;
  body?: T;
  headers?: Record<string, string>;
}

function fhirResult<T>(
  status: number,
  body: T,
  headers?: Record<string, string>,
): FhirResult<T> {
  return {
    status,
    body,
    headers: { 'Content-Type': 'application/fhir+json', ...headers },
  };
}

function resourceHeaders(resource: fhir4.Resource): Record<string, string> {
  const headers: Record<string, string> = {};
  if (resource.meta?.versionId) {
    headers['ETag'] = `W/"${resource.meta.versionId}"`;
  }
  if (resource.meta?.lastUpdated) {
    headers['Last-Modified'] = new Date(resource.meta.lastUpdated).toUTCString();
  }
  return headers;
}

export function ok<T>(body: T): FhirResult<T> {
  return fhirResult(200, body);
}

export function resourceOk(resource: fhir4.Resource): FhirResult<fhir4.Resource> {
  return fhirResult(200, resource, resourceHeaders(resource));
}

export function resourceCreated(resource: fhir4.Resource, location: string): FhirResult<fhir4.Resource> {
  return fhirResult(201, resource, { Location: location, ...resourceHeaders(resource) });
}

// ── OperationOutcome builders ─────────────────────────────────────────────────

type IssueSeverity = fhir4.OperationOutcomeIssue['severity'];
type IssueCode = fhir4.OperationOutcomeIssue['code'];

export function outcomeResult(
  status: number,
  severity: IssueSeverity,
  code: IssueCode,
  diagnostics: string,
  expression?: string[],
): FhirResult<fhir4.OperationOutcome> {
  return fhirResult(status, {
    resourceType: 'OperationOutcome',
    issue: [expression
      ? { severity, code, diagnostics, expression }
      : { severity, code, diagnostics }
    ]
  });
}

export function notFound(message: string): FhirResult<fhir4.OperationOutcome> {
  return outcomeResult(404, 'error', 'not-found', message);
}

export function badRequest(message: string, expression?: string[]): FhirResult<fhir4.OperationOutcome> {
  return outcomeResult(400, 'error', 'invalid', message, expression);
}

export function conflict(message: string): FhirResult<fhir4.OperationOutcome> {
  return outcomeResult(409, 'error', 'conflict', message);
}

export function fatal(message: string): FhirResult<fhir4.OperationOutcome> {
  return outcomeResult(500, 'fatal', 'processing', message);
}

export function badGateway(message: string): FhirResult<fhir4.OperationOutcome> {
  return outcomeResult(502, 'error', 'transient', message);
}

export function unauthorized(message: string): FhirResult<fhir4.OperationOutcome> {
  const result = outcomeResult(401, 'error', 'security', message);
  result.headers!['WWW-Authenticate'] = 'Bearer realm="fhir"';
  return result;
}

export function forbidden(message: string): FhirResult<fhir4.OperationOutcome> {
  return outcomeResult(403, 'error', 'forbidden', message);
}

export function noContent(): FhirResult<never> {
  return { status: 204 };
}

export function jsonResult<T>(body: T): FhirResult<T> {
  return { status: 200, body, headers: { 'Content-Type': 'application/json' } };
}

export function domainErrorToOutcomeResult(error: DomainError): FhirResult<fhir4.OperationOutcome> {
  switch (error.type) {
    case 'ResourceNotFound':
      return notFound(`${error.resourceType}/${error.id} not found`);
    case 'ResourceVersionConflict':
      return conflict(
        `Version conflict for ${error.resourceType}/${error.id}: ` +
        `client expected versionId "${error.expected}", server has "${error.actual}"`,
      );
    case 'ResourceReferenced':
      return conflict(
        `${error.resourceType}/${error.id} is referenced by ` +
        error.referencedBy.map((r) => `${r.resourceType}/${r.id}`).join(', '),
      );
    case 'ProcessingError':
      return fatal(error.message);
    default:
      return fatal('An unknown error occurred');
  }
}
