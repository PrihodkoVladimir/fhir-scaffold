import type * as fhir4 from 'fhir/r4';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { ok, err, type Result } from 'neverthrow';
import { type DomainError, resourceNotFound, resourceVersionConflict, resourceReferenced, processingError } from '../errors';
import { ResourceStore, type TransactionEntry } from '../ResourceStore';
import { type SearchParamDefinition } from '../searchParams';

const DDL = `
CREATE TABLE IF NOT EXISTS resources (
  resource_type TEXT NOT NULL,
  id            TEXT NOT NULL,
  version_id    INTEGER NOT NULL,
  last_updated  TEXT NOT NULL,
  data          TEXT NOT NULL,
  PRIMARY KEY (resource_type, id)
);

CREATE TABLE IF NOT EXISTS resource_history (
  resource_type TEXT NOT NULL,
  id            TEXT NOT NULL,
  version_id    INTEGER NOT NULL,
  last_updated  TEXT NOT NULL,
  data          TEXT NOT NULL,
  PRIMARY KEY (resource_type, id, version_id)
);

CREATE TABLE IF NOT EXISTS search_string (
  resource_type TEXT NOT NULL,
  id            TEXT NOT NULL,
  param_name    TEXT NOT NULL,
  value         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_string ON search_string (resource_type, param_name, value);

CREATE TABLE IF NOT EXISTS search_token (
  resource_type TEXT NOT NULL,
  id            TEXT NOT NULL,
  param_name    TEXT NOT NULL,
  system        TEXT NOT NULL DEFAULT '',
  code          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_token ON search_token (resource_type, param_name, code, system);

CREATE TABLE IF NOT EXISTS search_date (
  resource_type TEXT NOT NULL,
  id            TEXT NOT NULL,
  param_name    TEXT NOT NULL,
  value_date    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_date ON search_date (resource_type, param_name, value_date);

CREATE TABLE IF NOT EXISTS search_ref (
  resource_type TEXT NOT NULL,
  id            TEXT NOT NULL,
  param_name    TEXT NOT NULL,
  value         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_ref ON search_ref (resource_type, param_name, value);
`;

interface ResourceRow {
  resource_type: string;
  id: string;
  version_id: number;
  last_updated: string;
  data: string;
}

interface RefRow {
  resource_type: string;
  id: string;
}

interface TxState {
  inTransaction: boolean;
}

interface Stmts {
  insertResource: StatementSync;
  selectResource: StatementSync;
  updateResource: StatementSync;
  deleteResource: StatementSync;
  insertHistory: StatementSync;
  selectHistory: StatementSync;
  deleteHistory: StatementSync;
  selectAllHistory: StatementSync;
  clearStringIndex: StatementSync;
  clearTokenIndex: StatementSync;
  clearDateIndex: StatementSync;
  clearRefIndex: StatementSync;
  insertString: StatementSync;
  insertToken: StatementSync;
  insertDate: StatementSync;
  insertRef: StatementSync;
  selectIncomingRefs: StatementSync;
}

interface SqlCtx {
  db: DatabaseSync;
  stmts: Stmts;
  registry: Record<string, SearchParamDefinition[]>;
  tx: TxState;
}

export class SqliteResourceStore extends ResourceStore {
  private readonly ctx: SqlCtx;

  constructor(sqlitePath: string, registry: Record<string, SearchParamDefinition[]>) {
    super();
    if (sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(sqlitePath)), { recursive: true });
    }
    const db = new DatabaseSync(sqlitePath);
    db.exec(DDL);
    this.ctx = { db, stmts: prepareStmts(db), registry, tx: { inTransaction: false } };
  }

  create<T extends fhir4.Resource>(
    resourceType: string,
    body: Omit<T, 'id' | 'meta'>,
  ): Result<T, DomainError> {
    return sqlCreate(this.ctx, resourceType, body);
  }

  read<T extends fhir4.Resource>(resourceType: string, id: string): Result<T, DomainError> {
    return sqlRead(this.ctx, resourceType, id);
  }

  readVersion<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    versionId: string,
  ): Result<T, DomainError> {
    return sqlReadVersion(this.ctx, resourceType, id, versionId);
  }

  update<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    body: Omit<T, 'meta'>,
    ifMatch?: string,
  ): Result<T, DomainError> {
    return sqlUpdate(this.ctx, resourceType, id, body, ifMatch);
  }

  delete(resourceType: string, id: string): Result<void, DomainError> {
    return sqlDelete(this.ctx, resourceType, id);
  }

  history(resourceType: string, id: string): Result<fhir4.Resource[], DomainError> {
    return sqlHistory(this.ctx, resourceType, id);
  }

  listAll<T extends fhir4.Resource>(resourceType: string): T[] {
    return sqlListAll(this.ctx, resourceType);
  }

  search<T extends fhir4.Resource>(
    resourceType: string,
    params: Record<string, string>,
  ): Result<T[], DomainError> {
    return sqlSearch(this.ctx, resourceType, params);
  }

  override transaction(
    entries: TransactionEntry[],
    urnToId: Map<string, string>,
  ): Result<fhir4.BundleEntry[], DomainError> {
    return runInTx(this.ctx, () => super.transaction(entries, urnToId));
  }
}

// ── Store operations ──────────────────────────────────────────────────────────

function sqlCreate<T extends fhir4.Resource>(
  ctx: SqlCtx,
  resourceType: string,
  body: Omit<T, 'id' | 'meta'>,
): Result<T, DomainError> {
  return runInTx(ctx, () => {
    const id = uuidv4();
    const resource = { ...body, resourceType, id, meta: stampMeta(body as fhir4.Resource, '1') } as unknown as T;
    ctx.stmts.insertResource.run(resourceType, id, 1, resource.meta!.lastUpdated!, JSON.stringify(resource));
    populateIndex(ctx, resourceType, id, resource);
    return ok(resource);
  });
}

function sqlRead<T extends fhir4.Resource>(ctx: SqlCtx, resourceType: string, id: string): Result<T, DomainError> {
  const row = ctx.stmts.selectResource.get(resourceType, id) as ResourceRow | undefined;
  if (!row) {
    return err(resourceNotFound(resourceType, id));
  }
  return ok(JSON.parse(row.data) as T);
}

function sqlReadVersion<T extends fhir4.Resource>(
  ctx: SqlCtx,
  resourceType: string,
  id: string,
  versionId: string,
): Result<T, DomainError> {
  const currentRow = ctx.stmts.selectResource.get(resourceType, id) as ResourceRow | undefined;
  if (currentRow && String(currentRow.version_id) === versionId) {
    return ok(JSON.parse(currentRow.data) as T);
  }
  const histRow = ctx.stmts.selectHistory.get(resourceType, id, parseInt(versionId, 10)) as ResourceRow | undefined;
  if (!histRow) {
    return err(resourceNotFound(resourceType, `${id}/_history/${versionId}`));
  }
  return ok(JSON.parse(histRow.data) as T);
}

function sqlUpdate<T extends fhir4.Resource>(
  ctx: SqlCtx,
  resourceType: string,
  id: string,
  body: Omit<T, 'meta'>,
  ifMatch?: string,
): Result<T, DomainError> {
  return runInTx(ctx, () => {
    const existing = ctx.stmts.selectResource.get(resourceType, id) as ResourceRow | undefined;

    if (!existing) {
      const resource = { ...body, resourceType, id, meta: stampMeta(body as fhir4.Resource, '1') } as unknown as T;
      ctx.stmts.insertResource.run(resourceType, id, 1, resource.meta!.lastUpdated!, JSON.stringify(resource));
      populateIndex(ctx, resourceType, id, resource);
      return ok(resource);
    }

    const currentVersionId = String(existing.version_id);
    if (ifMatch !== undefined && currentVersionId !== ifMatch) {
      return err(resourceVersionConflict(resourceType, id, ifMatch, currentVersionId));
    }

    const nextVersion = String(existing.version_id + 1);
    const updated = { ...body, resourceType, id, meta: stampMeta(body as fhir4.Resource, nextVersion) } as unknown as T;
    ctx.stmts.insertHistory.run(resourceType, id, existing.version_id, existing.last_updated, existing.data);
    ctx.stmts.updateResource.run(parseInt(nextVersion, 10), updated.meta!.lastUpdated!, JSON.stringify(updated), resourceType, id);
    populateIndex(ctx, resourceType, id, updated);
    return ok(updated);
  });
}

function sqlDelete(ctx: SqlCtx, resourceType: string, id: string): Result<void, DomainError> {
  return runInTx(ctx, () => {
    const existing = ctx.stmts.selectResource.get(resourceType, id) as ResourceRow | undefined;
    if (!existing) {
      return err(resourceNotFound(resourceType, id));
    }

    const refRows = ctx.stmts.selectIncomingRefs.all(`${resourceType}/${id}`, resourceType, id) as unknown as RefRow[];
    if (refRows.length > 0) {
      return err(resourceReferenced(resourceType, id, refRows.map((r) => ({ resourceType: r.resource_type, id: r.id }))));
    }

    ctx.stmts.deleteResource.run(resourceType, id);
    ctx.stmts.deleteHistory.run(resourceType, id);
    ctx.stmts.clearStringIndex.run(resourceType, id);
    ctx.stmts.clearTokenIndex.run(resourceType, id);
    ctx.stmts.clearDateIndex.run(resourceType, id);
    ctx.stmts.clearRefIndex.run(resourceType, id);
    return ok(undefined);
  });
}

function sqlHistory(ctx: SqlCtx, resourceType: string, id: string): Result<fhir4.Resource[], DomainError> {
  const current = ctx.stmts.selectResource.get(resourceType, id) as ResourceRow | undefined;
  if (!current) {
    return err(resourceNotFound(resourceType, id));
  }
  const rows = ctx.stmts.selectAllHistory.all(resourceType, id, resourceType, id) as Array<{ version_id: number; data: string }>;
  return ok(rows.map((r) => JSON.parse(r.data) as fhir4.Resource));
}

function sqlListAll<T extends fhir4.Resource>(ctx: SqlCtx, resourceType: string): T[] {
  const rows = ctx.db.prepare('SELECT data FROM resources WHERE resource_type = ?').all(resourceType) as Array<{ data: string }>;
  return rows.map((r) => JSON.parse(r.data) as T);
}

function sqlSearch<T extends fhir4.Resource>(
  ctx: SqlCtx,
  resourceType: string,
  params: Record<string, string>,
): Result<T[], DomainError> {
  try {
    const conditions: string[] = ['resource_type = ?'];
    const args: string[] = [resourceType];
    const paramDefs = ctx.registry[resourceType] ?? [];

    for (const [paramName, paramValue] of Object.entries(params)) {
      const def = paramDefs.find((p) => p.name === paramName);
      if (!def) {
        console.warn(`[Search] Unknown search param "${paramName}" for ${resourceType}`);
        continue;
      }
      switch (def.type) {
        case 'string':
          conditions.push(`id IN (SELECT id FROM search_string WHERE resource_type=? AND param_name=? AND LOWER(value) LIKE LOWER(?) || '%')`);
          args.push(resourceType, paramName, paramValue);
          break;
        case 'token':
          addTokenCondition(conditions, args, resourceType, paramName, paramValue);
          break;
        case 'date':
          conditions.push(`id IN (SELECT id FROM search_date WHERE resource_type=? AND param_name=? AND value_date LIKE ? || '%')`);
          args.push(resourceType, paramName, paramValue);
          break;
        case 'reference':
          if (paramValue.includes('/')) {
            conditions.push(`id IN (SELECT id FROM search_ref WHERE resource_type=? AND param_name=? AND value=?)`);
            args.push(resourceType, paramName, paramValue);
            break;
          }
          conditions.push(`id IN (SELECT id FROM search_ref WHERE resource_type=? AND param_name=? AND value LIKE '%/' || ?)`);
          args.push(resourceType, paramName, paramValue);
          break;
        default:
          console.warn(`[Search] Unsupported param type "${def.type}" for "${paramName}"`);
      }
    }

    const sql = `SELECT data FROM resources WHERE ${conditions.join('\n  AND ')}`;
    const rows = ctx.db.prepare(sql).all(...args) as Array<{ data: string }>;
    return ok(rows.map((r) => JSON.parse(r.data) as T));
  } catch (e) {
    return err(processingError(e instanceof Error ? e.message : String(e)));
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function runInTx<T>(ctx: SqlCtx, fn: () => Result<T, DomainError>): Result<T, DomainError> {
  const nested = ctx.tx.inTransaction;
  if (!nested) {
    ctx.db.exec('BEGIN');
    ctx.tx.inTransaction = true;
  }
  try {
    const result = fn();
    if (nested) {
      return result;
    }
    ctx.tx.inTransaction = false;
    ctx.db.exec(result.isErr() ? 'ROLLBACK' : 'COMMIT');
    return result;
  } catch (e) {
    if (!nested) {
      ctx.db.exec('ROLLBACK');
      ctx.tx.inTransaction = false;
    }
    return err(processingError(e instanceof Error ? e.message : String(e)));
  }
}

function populateIndex(ctx: SqlCtx, resourceType: string, id: string, resource: fhir4.Resource): void {
  ctx.stmts.clearStringIndex.run(resourceType, id);
  ctx.stmts.clearTokenIndex.run(resourceType, id);
  ctx.stmts.clearDateIndex.run(resourceType, id);
  ctx.stmts.clearRefIndex.run(resourceType, id);

  const paramDefs = ctx.registry[resourceType] ?? [];
  for (const def of paramDefs) {
    const values = def.extract(resource);
    for (const value of values) {
      switch (def.type) {
        case 'string':
          ctx.stmts.insertString.run(resourceType, id, def.name, value);
          break;
        case 'token': {
          const [sys, code] = value.includes('|') ? value.split('|', 2) : ['', value];
          ctx.stmts.insertToken.run(resourceType, id, def.name, sys, code);
          break;
        }
        case 'date':
          ctx.stmts.insertDate.run(resourceType, id, def.name, value);
          break;
        case 'reference':
          ctx.stmts.insertRef.run(resourceType, id, def.name, value);
          break;
      }
    }
  }
}

function addTokenCondition(
  conditions: string[],
  args: string[],
  resourceType: string,
  paramName: string,
  paramValue: string,
): void {
  if (!paramValue.includes('|')) {
    conditions.push(`id IN (SELECT id FROM search_token WHERE resource_type=? AND param_name=? AND code=?)`);
    args.push(resourceType, paramName, paramValue);
    return;
  }
  const [sys, code] = paramValue.split('|', 2);
  if (sys && code) {
    conditions.push(`id IN (SELECT id FROM search_token WHERE resource_type=? AND param_name=? AND system=? AND code=?)`);
    args.push(resourceType, paramName, sys, code);
    return;
  }
  if (sys) {
    conditions.push(`id IN (SELECT id FROM search_token WHERE resource_type=? AND param_name=? AND system=?)`);
    args.push(resourceType, paramName, sys);
    return;
  }
  conditions.push(`id IN (SELECT id FROM search_token WHERE resource_type=? AND param_name=? AND code=?)`);
  args.push(resourceType, paramName, code);
}

function prepareStmts(db: DatabaseSync): Stmts {
  return {
    insertResource: db.prepare(
      'INSERT INTO resources (resource_type, id, version_id, last_updated, data) VALUES (?, ?, ?, ?, ?)',
    ),
    selectResource: db.prepare(
      'SELECT resource_type, id, version_id, last_updated, data FROM resources WHERE resource_type = ? AND id = ?',
    ),
    updateResource: db.prepare(
      'UPDATE resources SET version_id = ?, last_updated = ?, data = ? WHERE resource_type = ? AND id = ?',
    ),
    deleteResource: db.prepare('DELETE FROM resources WHERE resource_type = ? AND id = ?'),
    insertHistory: db.prepare(
      'INSERT INTO resource_history (resource_type, id, version_id, last_updated, data) VALUES (?, ?, ?, ?, ?)',
    ),
    selectHistory: db.prepare(
      'SELECT resource_type, id, version_id, last_updated, data FROM resource_history WHERE resource_type = ? AND id = ? AND version_id = ?',
    ),
    deleteHistory: db.prepare('DELETE FROM resource_history WHERE resource_type = ? AND id = ?'),
    selectAllHistory: db.prepare(`
      SELECT version_id, data FROM (
        SELECT version_id, data FROM resource_history WHERE resource_type = ? AND id = ?
        UNION ALL
        SELECT version_id, data FROM resources WHERE resource_type = ? AND id = ?
      ) ORDER BY version_id ASC
    `),
    clearStringIndex: db.prepare('DELETE FROM search_string WHERE resource_type = ? AND id = ?'),
    clearTokenIndex: db.prepare('DELETE FROM search_token WHERE resource_type = ? AND id = ?'),
    clearDateIndex: db.prepare('DELETE FROM search_date WHERE resource_type = ? AND id = ?'),
    clearRefIndex: db.prepare('DELETE FROM search_ref WHERE resource_type = ? AND id = ?'),
    insertString: db.prepare(
      'INSERT INTO search_string (resource_type, id, param_name, value) VALUES (?, ?, ?, ?)',
    ),
    insertToken: db.prepare(
      'INSERT INTO search_token (resource_type, id, param_name, system, code) VALUES (?, ?, ?, ?, ?)',
    ),
    insertDate: db.prepare(
      'INSERT INTO search_date (resource_type, id, param_name, value_date) VALUES (?, ?, ?, ?)',
    ),
    insertRef: db.prepare(
      'INSERT INTO search_ref (resource_type, id, param_name, value) VALUES (?, ?, ?, ?)',
    ),
    selectIncomingRefs: db.prepare(
      'SELECT DISTINCT resource_type, id FROM search_ref WHERE value = ? AND NOT (resource_type = ? AND id = ?)',
    ),
  };
}

function stampMeta(resource: fhir4.Resource, versionId: string): fhir4.Meta {
  return {
    ...(resource.meta ?? {}),
    versionId,
    lastUpdated: new Date().toISOString(),
  };
}
