export type StoreType = 'memory';

export interface FhirConfig {
  baseUrl: URL;
  storeType: StoreType;
  smartEnabled: boolean;
  oidcDiscoveryEndpoint?: URL;
}
