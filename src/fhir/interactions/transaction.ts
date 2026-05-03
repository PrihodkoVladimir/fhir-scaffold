import type * as fhir4 from 'fhir/r4';
import { v4 as uuidv4 } from 'uuid';
import { type ResourceStore, type TransactionEntry } from '../ResourceStore';
import { type FhirResult, ok, badRequest, domainErrorToOutcomeResult } from '../fhirResult';

export function processTransaction(
  store: ResourceStore,
  bundle: fhir4.Bundle,
): FhirResult<fhir4.Bundle | fhir4.OperationOutcome> {
  if (!bundle || bundle.resourceType !== 'Bundle' || bundle.type !== 'transaction') {
    return badRequest('Body must be a Bundle of type "transaction"');
  }

  const entries: fhir4.BundleEntry[] = bundle.entry ?? [];
  const urnToId = new Map<string, string>();

  const resolved: TransactionEntry[] = entries.map((entry) => {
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

  const txResult = store.transaction(resolved, urnToId);
  if (txResult.isErr()) {
    return domainErrorToOutcomeResult(txResult.error);
  }

  return ok({
    resourceType: 'Bundle',
    type: 'transaction-response' as const,
    entry: txResult.value,
  } satisfies fhir4.Bundle);
}
