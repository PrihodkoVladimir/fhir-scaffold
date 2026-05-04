export type StoreType = 'memory' | 'sqlite';

export type FhirConfig =
  | {
    storeType: 'memory';
    baseUrl: URL;
    smartEnabled: boolean;
    oidcDiscoveryEndpoint?: URL;
  }
  | {
    storeType: 'sqlite';
    sqlitePath: string;
    baseUrl: URL;
    smartEnabled:
    boolean;
    oidcDiscoveryEndpoint?: URL;
  };
