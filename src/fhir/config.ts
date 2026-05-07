export type StoreConfig = MemoryConfig | SqliteStore;
export type MemoryConfig = { storeType: 'memory' };
export type SqliteStore = { storeType: 'sqlite'; sqlitePath: string };
export type FhirConfig = {
  store: StoreConfig;
  fhirBaseUrl: URL;
};
