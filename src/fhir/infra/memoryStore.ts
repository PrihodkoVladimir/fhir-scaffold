import type * as fhir4 from 'fhir/r4';
import { v4 as uuidv4 } from 'uuid';
import { ok, err, type Result } from 'neverthrow';
import { type DomainError, resourceNotFound, resourceVersionConflict, resourceReferenced } from '../errors';
import { type ResourceStore } from '../ResourceStore';
import { type SearchParamDefinition } from '../searchParams';

interface StoredResource<T extends fhir4.Resource = fhir4.Resource> {
  current: T;
  history: T[];
  deleted: boolean;
}

export function createInMemoryResourceStore(
  registry: Record<string, SearchParamDefinition[]>,
): ResourceStore {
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
    } as unknown as T;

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
      } as unknown as T;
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
    } as unknown as T;

    existing.history.push(existing.current);
    existing.current = updated;
    return ok(updated);
  }

  function del(resourceType: string, id: string): Result<void, DomainError> {
    const entry = map.get(key(resourceType, id));
    if (!entry || entry.deleted) {
      return err(resourceNotFound(resourceType, id));
    }

    const refs = findReferences(resourceType, id);
    if (refs.length > 0) {
      return err(resourceReferenced(resourceType, id, refs));
    }

    entry.deleted = true;
    return ok(undefined);
  }

  function findReferences(
    targetType: string,
    targetId: string,
  ): Array<{ resourceType: string; id: string }> {
    const target = `${targetType}/${targetId}`;
    const refs: Array<{ resourceType: string; id: string }> = [];

    for (const [k, entry] of map.entries()) {
      if (entry.deleted) {
        continue;
      }
      const [rt] = k.split('/');
      if (rt === targetType && entry.current.id === targetId) {
        continue;
      }
      const paramDefs = registry[rt] ?? [];
      for (const def of paramDefs) {
        if (def.type !== 'reference') {
          continue;
        }
        const values = def.extract(entry.current);
        if (values.some((v) => v === target)) {
          refs.push({ resourceType: rt, id: entry.current.id! });
          break;
        }
      }
    }

    return refs;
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

  function search<T extends fhir4.Resource>(
    resourceType: string,
    params: Record<string, string>,
  ): Result<T[], DomainError> {
    const paramDefs = registry[resourceType] ?? [];
    const resources = listAll<T>(resourceType);

    const results = resources.filter((resource) => {
      for (const [paramName, paramValue] of Object.entries(params)) {
        const def = paramDefs.find((p) => p.name === paramName);
        if (!def) {
          console.warn(`[Search] Unknown search param "${paramName}" for ${resourceType}`);
          continue;
        }
        if (!matchParam(def, resource, paramValue)) {
          return false;
        }
      }
      return true;
    });

    return ok(results);
  }

  function withTransaction<T>(fn: () => Result<T, DomainError>): Result<T, DomainError> {
    return fn();
  }

  return {
    create,
    read,
    readVersion,
    update,
    delete: del,
    history,
    listAll,
    search,
    withTransaction,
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
  if (queryValue.includes('/')) {
    return indexValues.some((v) => v === queryValue);
  }
  return indexValues.some((v) => v.split('/').pop() === queryValue);
}
