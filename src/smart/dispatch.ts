import { type CompartmentChecker, type FhirResult, jsonResult } from '../fhir';
import { type SmartContext } from './scopes';
import { type SmartConfig } from './config';
import { type FhirTarget, enforceScope } from './scopeGuard';

export type DispatchRequest = {
  method: string;
  url: string;
  body: string;
  headers: Record<string, string | undefined>;
  smartContext?: SmartContext;
};

export type DispatchFn = (req: DispatchRequest) => Promise<FhirResult<unknown>>;

export function parseFhirUrl(method: string, path: string): FhirTarget | null {
  const segments = path.split('/').filter(Boolean);
  if (segments.length === 0) {
    return { kind: 'transaction' };
  }
  const [resourceType, id] = segments;
  if (!resourceType || !/^[A-Z]/.test(resourceType)) {
    return null;
  }
  const operation = method === 'GET' ? 'read' : 'write';
  return { kind: 'resource', resourceType, id, operation };
}

function patchMetadataResult(result: FhirResult<unknown>, smartConfig: SmartConfig): void {
  if (result.status !== 200 || !result.body) {
    return;
  }
  const body = result.body as { rest?: Array<{ security?: unknown }> };
  if (!body.rest?.[0]) {
    return;
  }
  body.rest[0].security = buildSmartSecurity(smartConfig);
}

function buildSmartSecurity(smartConfig: SmartConfig): object {
  return {
    cors: true,
    service: [
      {
        coding: [
          {
            system: 'http://terminology.hl7.org/CodeSystem/restful-security-service',
            code: 'SMART-on-FHIR',
          },
        ],
        text: 'OAuth2 using SMART-on-FHIR profile (see http://details.smarthealthit.org)',
      },
    ],
    extension: [
      {
        url: 'http://fhir-navigation.hl7.org/StructureDefinition/security-extensions-conformance',
        extension: [
          { url: 'authorize', valueUri: smartConfig.authorization_endpoint },
          { url: 'token', valueUri: smartConfig.token_endpoint },
        ],
      },
    ],
  };
}

export function createSmartDispatch(
  fhirDispatch: DispatchFn,
  checker: CompartmentChecker,
  smartConfig: SmartConfig,
  fhirBasePath: string,
): DispatchFn {
  return async function smartDispatch(req: DispatchRequest): Promise<FhirResult<unknown>> {
    const [rawPath, rawQuery = ''] = req.url.split('?', 2);
    const path = rawPath.slice(fhirBasePath.length) || '/';

    if (path.startsWith('/.well-known/smart-configuration')) {
      return jsonResult(smartConfig);
    }

    if (req.method === 'GET' && path === '/metadata') {
      const result = await fhirDispatch({ method: req.method, url: req.url, body: req.body, headers: req.headers });
      patchMetadataResult(result, smartConfig);
      return result;
    }

    const target = parseFhirUrl(req.method, path);
    const query = Object.fromEntries(new URLSearchParams(rawQuery));
    const params: Record<string, string> = {};
    if (target?.kind === 'resource' && target.id) {
      params.id = target.id;
    }

    const scopeError = await enforceScope(target, req.smartContext, checker, { query, params });
    if (scopeError) {
      return scopeError;
    }

    const queryStr = new URLSearchParams(query).toString();
    const dispatchUrl = queryStr ? `${rawPath}?${queryStr}` : rawPath;
    return fhirDispatch({ method: req.method, url: dispatchUrl, body: req.body, headers: req.headers });
  };
}
