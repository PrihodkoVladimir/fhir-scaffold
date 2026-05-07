import type * as fhir4 from 'fhir/r4';
import { type FhirResult, ok } from './fhirResult';
import { SEARCH_PARAM_REGISTRY } from './searchParams';

export class MetadataService {
  buildCapabilityStatement(): FhirResult<fhir4.CapabilityStatement> {
    const capability: fhir4.CapabilityStatement = {
      resourceType: 'CapabilityStatement',
      id: 'fhir-edu-server',
      meta: {
        versionId: '1',
        lastUpdated: new Date().toISOString(),
      },
      status: 'active',
      date: new Date().toISOString(),
      kind: 'instance',
      fhirVersion: '4.0.1',
      format: ['application/fhir+json', 'application/json'],
      rest: [
        {
          mode: 'server',
          resource: Object.keys(SEARCH_PARAM_REGISTRY).map((type) => {
            const searchParams = SEARCH_PARAM_REGISTRY[type] ?? [];
            return {
              type: type as fhir4.CapabilityStatementRestResource['type'],
              versioning: 'versioned',
              interaction: [
                { code: 'read' },
                { code: 'vread' },
                { code: 'update' },
                { code: 'delete' },
                { code: 'history-instance' },
                { code: 'create' },
                { code: 'search-type' },
              ],
              searchParam: searchParams.map((p) => ({
                name: p.name,
                type: p.type,
                documentation: p.documentation ?? '',
              })),
            };
          }),
        },
      ],
    };

    return ok(capability);
  }
}
