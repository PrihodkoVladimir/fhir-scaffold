import { type FhirConfig } from './config';
import { type ResourceStore } from './ResourceStore';
import { type FhirResult, badRequest, fatal, notFound } from './fhirResult';
import { type FhirRequest, buildFhirRoutes } from './routes';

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

export function createFhirDispatcher(store: ResourceStore, config: FhirConfig) {
  const routes = buildFhirRoutes(store, config);
  return async function dispatch(req: {
    method: string;
    url: string;
    body: string;
    headers: Record<string, string | undefined>;
  }): Promise<FhirResult<unknown>> {
    try {
      const [rawPath, rawQuery = ''] = req.url.split('?', 2);
      const path = rawPath.slice(config.fhirBaseUrl.pathname.length) || '/';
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
          const fhirReq: FhirRequest = { params, query, body, headers: req.headers };
          return await route.handler(fhirReq);
        }
      }
      return notFound(`${req.method} ${path}`);
    } catch (err) {
      return fatal(err instanceof Error ? err.message : String(err));
    }
  };
}
