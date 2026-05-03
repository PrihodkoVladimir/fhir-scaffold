import type * as fhir4 from 'fhir/r4';
import { ok, err, type Result } from 'neverthrow';
import { type DomainError, processingError } from './errors';

export interface TransactionEntry {
  method: string;
  url: string;
  resource?: fhir4.Resource;
  assignedId?: string;
}

export abstract class ResourceStore {
  abstract create<T extends fhir4.Resource>(
    resourceType: string,
    body: Omit<T, 'id' | 'meta'>,
  ): Result<T, DomainError>;

  abstract read<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
  ): Result<T, DomainError>;

  abstract readVersion<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    versionId: string,
  ): Result<T, DomainError>;

  abstract update<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    body: Omit<T, 'meta'>,
    ifMatch?: string,
  ): Result<T, DomainError>;

  abstract delete(
    resourceType: string,
    id: string,
  ): Result<void, DomainError>;

  abstract history(
    resourceType: string,
    id: string,
  ): Result<fhir4.Resource[], DomainError>;

  abstract listAll<T extends fhir4.Resource>(resourceType: string): T[];

  abstract search<T extends fhir4.Resource>(
    resourceType: string,
    params: Record<string, string>,
  ): Result<T[], DomainError>;

  transaction(
    entries: TransactionEntry[],
    urnToId: Map<string, string>,
  ): Result<fhir4.BundleEntry[], DomainError> {
    const responseEntries: fhir4.BundleEntry[] = [];
    for (const entry of entries) {
      const result = this.processEntry(entry, urnToId, entries);
      if (result.isErr()) {
        return err(result.error);
      }
      responseEntries.push(result.value);
    }
    return ok(responseEntries);
  }

  private processEntry(
    entry: TransactionEntry,
    urnToId: Map<string, string>,
    allEntries: TransactionEntry[],
  ): Result<fhir4.BundleEntry, DomainError> {
    const { method, url, resource, assignedId } = entry;
    const r = resource ? (resolveRefs(resource, urnToId, allEntries) as fhir4.Resource) : undefined;

    switch (method) {
      case 'POST': {
        if (!r || !assignedId) {
          return err(processingError('Invalid POST entry: missing resource or assignedId'));
        }
        return this.update(url, assignedId, { ...r, id: assignedId }).map((created) => ({
          response: {
            status: '201 Created',
            location: `${url}/${assignedId}`,
            etag: `W/"${created.meta?.versionId}"`,
          },
        }));
      }
      case 'PUT': {
        if (!r) {
          return err(processingError('Invalid PUT entry: missing resource'));
        }
        const [resourceType, id] = parseResourceUrl(url);
        return this.update(resourceType, id, { ...r, id }).map((updated) => ({
          response: {
            status: '200 OK',
            etag: `W/"${updated.meta?.versionId}"`,
          },
        }));
      }
      case 'DELETE': {
        const [resourceType, id] = parseResourceUrl(url);
        return this.delete(resourceType, id).map(() => ({
          response: { status: '204 No Content' },
        }));
      }
      case 'GET': {
        const [resourceType, id] = parseResourceUrl(url);
        return this.read(resourceType, id).map((resource) => ({
          resource,
          response: { status: '200 OK' },
        }));
      }
      default:
        return err(processingError(`Unsupported transaction method: ${method} ${url}`));
    }
  }
}

function resolveRefs(
  obj: unknown,
  urnToId: Map<string, string>,
  allEntries: TransactionEntry[],
): unknown {
  if (Array.isArray(obj)) {
    return obj.map((v) => resolveRefs(v, urnToId, allEntries));
  }

  if (obj && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([k, v]) => [
        k,
        resolveRefs(v, urnToId, allEntries),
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

  const entry = allEntries.find((e) => e.assignedId === id);
  return `${entry?.resource?.resourceType ?? 'Unknown'}/${id}`;
}

function parseResourceUrl(url: string): [resourceType: string, id: string] {
  const [resourceType, id] = url.split('/');
  return [resourceType, id];
}
