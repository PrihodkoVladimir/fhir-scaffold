import { v4 as uuidv4 } from 'uuid';
import { ok, err, type Result } from 'neverthrow';
import { type DomainError, resourceNotFound, resourceVersionConflict } from '../errors';
import { type ResourceStore } from '../ResourceStore';

interface StoredResource<T extends fhir4.Resource = fhir4.Resource> {
  current: T;
  history: T[];
  deleted: boolean;
}

export function createInMemoryResourceStore(): ResourceStore {
  const map = new Map<string, StoredResource>();

  function create<T extends fhir4.Resource>(
    resourceType: string,
    body: Omit<T, 'id' | 'meta'>,
  ): Result<T, DomainError> {
    const id = uuidv4();
    const resource = {
      ...body,
      resourceType,
      id,
      meta: stampMeta(body as fhir4.Resource, '1'),
    } as T;

    map.set(key(resourceType, id), {
      current: resource,
      history: [],
      deleted: false,
    });
    return ok(resource);
  }

  function read<T extends fhir4.Resource>(resourceType: string, id: string): Result<T, DomainError> {
    const entry = map.get(key(resourceType, id));
    if (!entry || entry.deleted) {
      return err(resourceNotFound(resourceType, id));
    }
    return ok(entry.current as T);
  }

  function readVersion<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    versionId: string,
  ): Result<T, DomainError> {
    const entry = map.get(key(resourceType, id));
    if (!entry) {
      return err(resourceNotFound(resourceType, id));
    }
    if (entry.current.meta?.versionId === versionId) {
      return ok(entry.current as T);
    }
    const historical = entry.history.find((r) => r.meta?.versionId === versionId);
    if (!historical) {
      return err(resourceNotFound(resourceType, `${id}/_history/${versionId}`));
    }
    return ok(historical as T);
  }

  function update<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    body: Omit<T, 'meta'>,
    ifMatch?: string,
  ): Result<T, DomainError> {
    const existing = map.get(key(resourceType, id));
    const isNew = !existing || existing.deleted;

    if (isNew) {
      const resource = {
        ...body,
        resourceType,
        id,
        meta: stampMeta(body as fhir4.Resource, '1'),
      } as T;
      map.set(key(resourceType, id), { current: resource, history: [], deleted: false });
      return ok(resource);
    }

    if (ifMatch !== undefined && existing.current.meta?.versionId !== ifMatch) {
      return err(resourceVersionConflict(
        resourceType, id, ifMatch, existing.current.meta?.versionId ?? 'unknown',
      ));
    }

    const nextVersion = String(Number(existing.current.meta?.versionId ?? '0') + 1);
    const updated = {
      ...body,
      resourceType,
      id,
      meta: stampMeta(body as fhir4.Resource, nextVersion),
    } as T;

    existing.history.push(existing.current);
    existing.current = updated;
    return ok(updated);
  }

  function del(resourceType: string, id: string): Result<void, DomainError> {
    const entry = map.get(key(resourceType, id));
    if (!entry || entry.deleted) {
      return err(resourceNotFound(resourceType, id));
    }
    entry.deleted = true;
    return ok(undefined);
  }

  function history(resourceType: string, id: string): Result<fhir4.Resource[], DomainError> {
    const entry = map.get(key(resourceType, id));
    if (!entry) {
      return err(resourceNotFound(resourceType, id));
    }
    return ok([...entry.history, entry.current]);
  }

  function listAll<T extends fhir4.Resource>(resourceType: string): T[] {
    const results: T[] = [];
    for (const [k, entry] of map.entries()) {
      if (k.startsWith(`${resourceType}/`) && !entry.deleted) {
        results.push(entry.current as T);
      }
    }
    return results;
  }

  return {
    create,
    read,
    readVersion,
    update,
    delete: del,
    history,
    listAll
  };
}

function key(resourceType: string, id: string): string {
  return `${resourceType}/${id}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function stampMeta(resource: fhir4.Resource, versionId: string): fhir4.Meta {
  return {
    ...(resource.meta ?? {}),
    versionId,
    lastUpdated: nowIso(),
  };
}

