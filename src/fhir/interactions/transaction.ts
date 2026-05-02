import { v4 as uuidv4 } from 'uuid';
import { ok as resultOk, err, type Result } from 'neverthrow';
import { type ResourceStore } from '../ResourceStore';
import { type FhirResult, ok, badRequest, domainErrorToOutcomeResult } from '../fhirResult';
import { type DomainError, processingError } from '../errors';

interface ResolvedEntry {
  method: string;
  url: string;
  resource?: fhir4.Resource;
  assignedId?: string;
}

export function processTransaction(
  store: ResourceStore,
  bundle: fhir4.Bundle<fhir4.Resource>,
): FhirResult<fhir4.Bundle<fhir4.Resource> | fhir4.OperationOutcome> {
  if (!bundle || bundle.resourceType !== 'Bundle' || bundle.type !== 'transaction') {
    return badRequest('Body must be a Bundle of type "transaction"');
  }

  const entries: fhir4.BundleEntry<fhir4.Resource>[] = bundle.entry ?? [];

  const urnToId = new Map<string, string>();
  const resolved: ResolvedEntry[] = entries.map((entry) => {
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

  const txResult = store.withTransaction((): Result<fhir4.BundleEntry<fhir4.Resource>[], DomainError> => {
    const responseEntries: fhir4.BundleEntry<fhir4.Resource>[] = [];
    for (const entry of resolved) {
      const result = processEntry(store, entry, urnToId, resolved);
      if (result.isErr()) {
        return err(result.error);
      }
      responseEntries.push(result.value);
    }
    return resultOk(responseEntries);
  });

  if (txResult.isErr()) {
    return domainErrorToOutcomeResult(txResult.error);
  }

  return ok({
    resourceType: 'Bundle',
    type: 'transaction-response' as const,
    entry: txResult.value,
  } satisfies fhir4.Bundle<fhir4.Resource>);
}

function resolveRefs(
  obj: unknown,
  urnToId: Map<string, string>,
  resolved: ResolvedEntry[],
): unknown {
  if (Array.isArray(obj)) {
    return obj.map((v) => resolveRefs(v, urnToId, resolved));
  }

  if (obj && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([k, v]) => [
        k,
        resolveRefs(v, urnToId, resolved),
      ]),
    );
  }

  if (typeof obj !== 'string') {
    return obj;
  }

  const id = urnToId.get(obj);
  if (!id) {
    return obj;
  }

  const entry = resolved.find((e) => e.assignedId === id);
  return `${entry?.resource?.resourceType ?? 'Unknown'}/${id}`;
}

function processEntry(
  store: ResourceStore,
  entry: ResolvedEntry,
  urnToId: Map<string, string>,
  resolved: ResolvedEntry[],
): Result<fhir4.BundleEntry<fhir4.Resource>, DomainError> {
  const { method, url, resource, assignedId } = entry;
  const r = resource
    ? (resolveRefs(resource, urnToId, resolved) as fhir4.Resource)
    : undefined;

  switch (method) {
    case 'POST': {
      if (!r || !assignedId) {
        return err(processingError(`Invalid POST entry: missing resource or assignedId`));
      }
      return store.update(url, assignedId, { ...r, id: assignedId }).map((created) => ({
        response: {
          status: '201 Created',
          location: `${url}/${assignedId}`,
          etag: `W/"${created.meta?.versionId}"`,
        },
      }));
    }
    case 'PUT': {
      if (!r) {
        return err(processingError(`Invalid PUT entry: missing resource`));
      }
      const [resourceType, id] = parseResourceUrl(url);
      return store.update(resourceType, id, { ...r, id }).map((updated) => ({
        response: {
          status: '200 OK',
          etag: `W/"${updated.meta?.versionId}"`,
        },
      }));
    }
    case 'DELETE': {
      const [resourceType, id] = parseResourceUrl(url);
      return store.delete(resourceType, id).map(() => ({
        response: { status: '204 No Content' },
      }));
    }
    case 'GET': {
      const [resourceType, id] = parseResourceUrl(url);
      return store.read(resourceType, id).map((resource) => ({
        resource,
        response: { status: '200 OK' },
      }));
    }
    default:
      return err(processingError(`Unsupported transaction method: ${method} ${url}`));
  }
}

function parseResourceUrl(url: string): [resourceType: string, id: string] {
  const [resourceType, id] = url.split('/');
  return [resourceType, id];
}
