import type * as fhir4 from 'fhir/r4';
import { type ResourceStore } from '../ResourceStore';
import { type FhirResult, ok, domainErrorToOutcomeResult } from '../fhirResult';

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
