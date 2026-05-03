import type * as fhir4 from 'fhir/r4';
import { v4 as uuidv4 } from 'uuid';
import { ResourceStore, type TransactionEntry } from './ResourceStore';
import { type FhirResult, ok, resourceOk, resourceCreated, noContent, badRequest, domainErrorToOutcomeResult } from './fhirResult';

// ── CRUD ──────────────────────────────────────────────────────────────────────

export function create(
  store: ResourceStore,
  resourceType: string,
  body: unknown,
  baseUrl: string,
): FhirResult {
  const resource = body as fhir4.Resource;
  if (!resource || resource.resourceType !== resourceType) {
    return badRequest(`Body must be a ${resourceType} resource`, ['resourceType']);
  }

  return store.create(resourceType, resource).match(
    (created) => resourceCreated(created, `${baseUrl}/${created.id}`),
    domainErrorToOutcomeResult,
  );
}

export function read(store: ResourceStore, resourceType: string, id: string): FhirResult {
  return store.read(resourceType, id).match(resourceOk, domainErrorToOutcomeResult);
}

export function readVersion(
  store: ResourceStore,
  resourceType: string,
  id: string,
  vid: string,
): FhirResult {
  return store.readVersion(resourceType, id, vid).match(resourceOk, domainErrorToOutcomeResult);
}

export function update(
  store: ResourceStore,
  resourceType: string,
  id: string,
  body: unknown,
  ifMatch?: string,
): FhirResult {
  const resource = body as fhir4.Resource;
  if (!resource || resource.resourceType !== resourceType) {
    return badRequest(`Body must be a ${resourceType} resource`, ['resourceType']);
  }

  return store.update(resourceType, id, { ...resource, id }, ifMatch).match(
    resourceOk,
    domainErrorToOutcomeResult,
  );
}

export function deleteResource(store: ResourceStore, resourceType: string, id: string): FhirResult {
  return store.delete(resourceType, id).match(() => noContent(), domainErrorToOutcomeResult);
}

export function history(
  store: ResourceStore,
  resourceType: string,
  id: string,
  baseUrl: string,
): FhirResult {
  return store.history(resourceType, id).match(
    (versions) => ok(buildHistoryBundle(versions, `${baseUrl}/${id}/_history`)),
    domainErrorToOutcomeResult,
  );
}

function buildHistoryBundle(resources: fhir4.Resource[], selfUrl: string): fhir4.Bundle {
  return {
    resourceType: 'Bundle',
    type: 'history',
    total: resources.length,
    link: [{ relation: 'self', url: selfUrl }],
    entry: resources.map((r) => ({
      resource: r,
      request: { method: 'GET' as const, url: `${r.resourceType}/${r.id}/_history/${r.meta?.versionId}` },
      response: { status: '200 OK', etag: `W/"${r.meta?.versionId}"` },
    })),
  };
}

// ── Search ────────────────────────────────────────────────────────────────────

const RESERVED = new Set(['_format', '_summary', '_pretty', '_count', '_offset', '_sort']);

export function search(
  store: ResourceStore,
  resourceType: string,
  queryParams: Record<string, string>,
  baseUrl: string,
): FhirResult {
  const cleanedParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(queryParams)) {
    if (!RESERVED.has(k)) {
      cleanedParams[k] = v;
    }
  }

  const result = store.search(resourceType, cleanedParams);
  if (result.isErr()) {
    return domainErrorToOutcomeResult(result.error);
  }

  const selfUrl = `${baseUrl}?${new URLSearchParams(queryParams).toString()}`;
  return ok(buildSearchBundle(result.value, selfUrl));
}

function buildSearchBundle(resources: fhir4.Resource[], selfUrl: string): fhir4.Bundle {
  const baseResourceUrl = selfUrl.split('?')[0].replace(/\/$/, '');
  return {
    resourceType: 'Bundle',
    type: 'searchset',
    total: resources.length,
    link: [{ relation: 'self', url: selfUrl }],
    entry: resources.map((r) => ({
      fullUrl: `${baseResourceUrl}/${r.id}`,
      resource: r,
      search: { mode: 'match' },
    })),
  };
}

// ── Transaction ───────────────────────────────────────────────────────────────

export function processTransaction(
  store: ResourceStore,
  bundle: fhir4.Bundle,
): FhirResult<fhir4.Bundle | fhir4.OperationOutcome> {
  if (!bundle || bundle.resourceType !== 'Bundle' || bundle.type !== 'transaction') {
    return badRequest('Body must be a Bundle of type "transaction"');
  }

  const entries: fhir4.BundleEntry[] = bundle.entry ?? [];
  const urnToId = new Map<string, string>();

  const resolved: TransactionEntry[] = entries.map((entry) => {
    const method = entry.request?.method ?? '';
    const url = entry.request?.url ?? '';
    const resource = entry.resource as fhir4.Resource;

    if (method !== 'POST') {
      return { method, url, resource };
    }

    const assignedId = uuidv4();
    if (entry.fullUrl?.startsWith('urn:uuid:')) {
      urnToId.set(entry.fullUrl, assignedId);
    }
    return { method, url, resource, assignedId };
  });

  const txResult = store.transaction(resolved, urnToId);
  if (txResult.isErr()) {
    return domainErrorToOutcomeResult(txResult.error);
  }

  return ok({
    resourceType: 'Bundle',
    type: 'transaction-response' as const,
    entry: txResult.value,
  } satisfies fhir4.Bundle);
}
