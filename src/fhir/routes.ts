import type * as fhir4 from 'fhir/r4';
import { type FhirConfig } from './config';
import { type ResourceStore } from './ResourceStore';
import { type FhirResult, ok, badGateway, jsonResult } from './fhirResult';
import { type SmartConfig, getSmartConfig, buildCapabilityStatement } from './metadata';
import { search, create, read, readVersion, history, update, deleteResource, processTransaction } from './interactions';
import { SEARCH_PARAM_REGISTRY } from './searchParams';

export interface FhirRequest {
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string | undefined>;
}

export interface FhirRoute {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  handler: (req: FhirRequest) => FhirResult<unknown> | Promise<FhirResult<unknown>>;
}

function resourceRoutes(store: ResourceStore, resourceType: string, baseUrl: string): FhirRoute[] {
  const base = `/${resourceType}`;
  return [
    {
      method: 'GET',
      path: base,
      handler: (req) => search(store, resourceType, req.query, baseUrl),
    },
    {
      method: 'POST',
      path: base,
      handler: (req) => create(store, resourceType, req.body, baseUrl),
    },
    {
      method: 'GET',
      path: `${base}/:id/_history/:vid`,
      handler: (req) => readVersion(store, resourceType, req.params.id, req.params.vid),
    },
    {
      method: 'GET',
      path: `${base}/:id/_history`,
      handler: (req) => history(store, resourceType, req.params.id, baseUrl),
    },
    {
      method: 'GET',
      path: `${base}/:id`,
      handler: (req) => read(store, resourceType, req.params.id),
    },
    {
      method: 'PUT',
      path: `${base}/:id`,
      handler: (req) => {
        const ifMatch = req.headers['if-match']?.replace(/^W\/"(.+)"$/, '$1');
        return update(store, resourceType, req.params.id, req.body, ifMatch);
      },
    },
    {
      method: 'DELETE',
      path: `${base}/:id`,
      handler: (req) => deleteResource(store, resourceType, req.params.id),
    },
  ];
}

export function buildFhirRoutes(store: ResourceStore, config: FhirConfig): FhirRoute[] {
  const routes: FhirRoute[] = [];

  if (config.smartEnabled) {
    routes.push({
      method: 'GET',
      path: '/.well-known/smart-configuration',
      handler: async () => {
        const result = await getSmartConfig(config);
        return result.match<FhirResult<unknown>>(
          (smartConfig) => jsonResult(smartConfig),
          (error) => badGateway(error),
        );
      },
    });
  }

  routes.push({
    method: 'GET',
    path: '/metadata',
    handler: async () => {
      let smartConfig: SmartConfig | undefined;
      if (config.smartEnabled) {
        const result = await getSmartConfig(config);
        result.match(
          (sc) => { smartConfig = sc; },
          (error) => { console.error('Failed to include SMART security in metadata:', error); },
        );
      }
      return ok(buildCapabilityStatement(smartConfig));
    },
  });

  routes.push({
    method: 'POST',
    path: '/',
    handler: (req) => processTransaction(store, req.body as fhir4.Bundle),
  });

  for (const resourceType of Object.keys(SEARCH_PARAM_REGISTRY)) {
    const baseUrl = `${config.baseUrl.href}/${resourceType}`;
    routes.push(...resourceRoutes(store, resourceType, baseUrl));
  }

  return routes;
}
