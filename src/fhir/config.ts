export type StoreConfig =
  | { storeType: 'memory' }
  | { storeType: 'sqlite'; sqlitePath: string };

export type FhirConfig = {
  store: StoreConfig;
  fhirBaseUrl: URL;
  oidcDiscoveryEndpoint?: URL;
};
