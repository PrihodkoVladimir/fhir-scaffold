import type * as fhir4 from 'fhir/r4';
import { type Result } from 'neverthrow';
import { type DomainError } from './errors';

export interface ResourceStore {
  create<T extends fhir4.Resource>(
    resourceType: string,
    body: Omit<T, 'id' | 'meta'>,
  ): Result<T, DomainError>;

  read<T extends fhir4.Resource>(
    resourceType: string,
    id: string
  ): Result<T, DomainError>;

  readVersion<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    versionId: string,
  ): Result<T, DomainError>;

  update<T extends fhir4.Resource>(
    resourceType: string,
    id: string,
    body: Omit<T, 'meta'>,
    ifMatch?: string,
  ): Result<T, DomainError>;

  delete(
    resourceType: string,
    id: string
  ): Result<void, DomainError>;

  history(
    resourceType: string,
    id: string
  ): Result<fhir4.Resource[], DomainError>;

  listAll<T extends fhir4.Resource>(
    resourceType: string
  ): T[];

  search<T extends fhir4.Resource>(
    resourceType: string,
    params: Record<string, string>,
  ): Result<T[], DomainError>;

  withTransaction<T>(fn: () => Result<T, DomainError>): Result<T, DomainError>;
}
