import { type ResourceStore } from '../ResourceStore';
import { type FhirResult, ok } from '../fhirResult';
import { type SearchParamDefinition, SEARCH_PARAM_REGISTRY } from '../searchParams';

export function search(
  store: ResourceStore,
  resourceType: string,
  queryParams: Record<string, string>,
  baseUrl: string,
): FhirResult {
  const results = applySearchParams(resourceType, store.listAll(resourceType), queryParams);
  const selfUrl = `${baseUrl}?${new URLSearchParams(queryParams).toString()}`;
  return ok(buildSearchBundle(results, selfUrl));
}

function applySearchParams<T extends fhir4.Resource>(
  resourceType: string,
  resources: T[],
  queryParams: Record<string, string>,
  onUnknownParam: (msg: string) => void = console.warn,
): T[] {
  const RESERVED = new Set(['_format', '_summary', '_pretty', '_count', '_offset', '_sort']);
  const paramDefs = SEARCH_PARAM_REGISTRY[resourceType] ?? [];

  return resources.filter((resource) => {
    for (const [paramName, paramValue] of Object.entries(queryParams)) {
      if (RESERVED.has(paramName)) {
        continue;
      }

      const def = paramDefs.find((p) => p.name === paramName);
      if (!def) {
        onUnknownParam(`[Search] Unknown search param "${paramName}" for ${resourceType}`);
        continue;
      }

      if (!matchParam(def, resource, paramValue)) {
        return false;
      }
    }
    return true;
  });
}

function matchParam(param: SearchParamDefinition, resource: fhir4.Resource, queryValue: string): boolean {
  const indexValues = param.extract(resource);
  if (indexValues.length === 0) {
    return false;
  }

  switch (param.type) {
    case 'string':
      return matchString(indexValues, queryValue);
    case 'token':
      return matchToken(indexValues, queryValue);
    case 'date':
      return matchDate(indexValues, queryValue);
    case 'reference':
      return matchReference(indexValues, queryValue);
    default:
      return false;
  }
}

function matchString(indexValues: string[], queryValue: string): boolean {
  const q = queryValue.toLowerCase();
  return indexValues.some((v) => v.toLowerCase().startsWith(q));
}

function matchToken(indexValues: string[], queryValue: string): boolean {
  if (queryValue.includes('|')) {
    const [querySystem, queryCode] = queryValue.split('|', 2);
    return indexValues.some((v) => {
      const [sys, code] = v.split('|', 2);
      const systemMatch = querySystem === '' || sys === querySystem;
      const codeMatch = queryCode === '' || code === queryCode;
      return systemMatch && codeMatch;
    });
  }
  return indexValues.some((v) => {
    const code = v.includes('|') ? v.split('|')[1] : v;
    return code === queryValue;
  });
}

function matchDate(indexValues: string[], queryValue: string): boolean {
  return indexValues.some((v) => v.startsWith(queryValue));
}

function matchReference(indexValues: string[], queryValue: string): boolean {
  return indexValues.some((v) => {
    if (queryValue.includes('/')) {
      return v === queryValue;
    }
    const id = v.split('/').pop() ?? '';
    return id === queryValue;
  });
}

function buildSearchBundle(resources: fhir4.Resource[], selfUrl: string): fhir4.Bundle<fhir4.Resource> {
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
