import type * as fhir4 from 'fhir/r4';
import { type ResourceStore } from '../ResourceStore';
import { type FhirResult, resourceCreated, badRequest, resourceOk, domainErrorToOutcomeResult, noContent, ok } from '../fhirResult';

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
  return store.delete(resourceType, id).match(
    () => noContent(),
    domainErrorToOutcomeResult,
  );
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
      request: {
        method: 'GET' as const,
        url: `${r.resourceType}/${r.id}/_history/${r.meta?.versionId}`,
      },
      response: { status: '200 OK', etag: `W/"${r.meta?.versionId}"` },
    })),
  };
}
