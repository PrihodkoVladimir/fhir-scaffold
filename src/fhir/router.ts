import type * as fhir4 from 'fhir/r4';
import { type FhirConfig } from './config';
import { type ResourceStore } from './ResourceStore';
import { createInMemoryResourceStore } from './infra/memoryStore';
import { createSqliteResourceStore } from './infra/sqliteStore';
import { type FhirResult, ok, badGateway, badRequest, fatal, jsonResult, notFound } from './fhirResult';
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

// ── Dispatcher ────────────────────────────────────────────────────────────────

function matchPath(pattern: string, path: string): Record<string, string> | null {
  const pp = pattern.split('/');
  const vp = path.split('/');
  if (pp.length !== vp.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(':')) {
      params[pp[i].slice(1)] = vp[i];
    } else if (pp[i] !== vp[i]) {
      return null;
    }
  }
  return params;
}

function createStore(config: FhirConfig): ResourceStore {
  switch (config.storeType) {
    case 'memory':
      return createInMemoryResourceStore(SEARCH_PARAM_REGISTRY);
    case 'sqlite':
      return createSqliteResourceStore(config.sqlitePath, SEARCH_PARAM_REGISTRY);
  }
}

export function createFhirDispatcher(config: FhirConfig) {
  const routes = buildFhirRoutes(createStore(config), config);
  return async function dispatch(req: {
    method: string;
    url: string;
    body: string;
    headers: Record<string, string | undefined>;
  }): Promise<FhirResult<unknown>> {
    try {
      const [rawPath, rawQuery = ''] = req.url.split('?', 2);
      const path = rawPath.slice(config.baseUrl.pathname.length) || '/';
      const query = Object.fromEntries(new URLSearchParams(rawQuery));

      let body: unknown;
      if (req.body) {
        try {
          body = JSON.parse(req.body);
        } catch {
          return badRequest('Invalid JSON');
        }
      }

      for (const route of routes) {
        if (route.method !== req.method) {
          continue;
        }
        const params = matchPath(route.path, path);
        if (params !== null) {
          return await route.handler({
            params,
            query,
            body,
            headers: req.headers
          });
        }
      }
      return notFound(`${req.method} ${path}`);
    } catch (err) {
      return fatal(err instanceof Error ? err.message : String(err));
    }
  };
}
