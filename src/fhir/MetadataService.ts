import type * as fhir4 from 'fhir/r4';
import { ResultAsync, okAsync, errAsync } from 'neverthrow';
import { type FhirResult, ok, jsonResult, badGateway } from './fhirResult';
import { SEARCH_PARAM_REGISTRY } from './searchParams';

interface MetadataServiceConfig {
  smartEnabled: boolean;
  oidcDiscoveryEndpoint?: URL;
}

interface OpenIdConfig {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface SmartConfig {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  scopes_supported: string[];
  response_types_supported: string[];
  capabilities: string[];
}

export class MetadataService {
  private cache: SmartConfig | null = null;

  constructor(private readonly config: MetadataServiceConfig) { }

  private fetchSmartConfig(): ResultAsync<SmartConfig, string> {
    if (this.cache) {
      return okAsync(this.cache);
    }

    if (!this.config.oidcDiscoveryEndpoint) {
      return errAsync('OIDC_DISCOVERY_ENDPOINT is not configured');
    }

    const endpoint = this.config.oidcDiscoveryEndpoint;

    return ResultAsync.fromPromise(
      fetch(endpoint).then(async (response) => {
        if (!response.ok) {
          throw new Error(`Failed to fetch OpenID configuration: ${response.statusText}`);
        }
        return (await response.json()) as OpenIdConfig;
      }),
      (e) => (e instanceof Error ? e.message : String(e)),
    ).map(({ issuer, authorization_endpoint, token_endpoint, jwks_uri }) => {
      this.cache = {
        issuer,
        authorization_endpoint,
        token_endpoint,
        jwks_uri,
        scopes_supported: [
          'openid',
          'profile',
          'fhirUser',
          'launch',
          'launch/patient',
          'patient/*.read',
          'patient/*.write',
          'user/*.read',
          'user/*.write',
          'system/*.read',
          'system/*.write',
        ],
        response_types_supported: ['code'],
        capabilities: [
          'launch-ehr',
          'launch-standalone',
          'client-public',
          'client-confidential-symmetric',
          'sso-openid-connect',
          'context-banner',
          'context-style',
          'context-ehr-patient',
          'permission-patient',
          'permission-user',
          'permission-offline',
        ],
      };
      return this.cache;
    });
  }

  async getSmartConfig(): Promise<FhirResult<unknown>> {
    const result = await this.fetchSmartConfig();
    return result.match(
      (sc) => jsonResult(sc),
      (err) => badGateway(err),
    );
  }

  async buildCapabilityStatement(): Promise<FhirResult<fhir4.CapabilityStatement>> {
    let smartConfig: SmartConfig | undefined;
    if (this.config.smartEnabled) {
      const result = await this.fetchSmartConfig();
      result.match(
        (sc) => { smartConfig = sc; },
        (error) => { console.error('Failed to include SMART security in metadata:', error); },
      );
    }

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

    if (smartConfig) {
      capability.rest![0].security = {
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

    return ok(capability);
  }
}
