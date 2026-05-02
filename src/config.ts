export type AppConfig = ReturnType<typeof loadConfig>;
export const config: AppConfig = loadConfig();

function loadConfig() {
  const nodeEnv = (process.env.NODE_ENV || 'production') as 'development' | 'production';
  const port = getPort();
  const baseUrl = getBaseUrl();
  const fhirBaseUrl = new URL(`${baseUrl.origin}/fhir`);
  const oidcDiscoveryEndpoint = getOidcDiscoveryEndpoint();
  const smartEnabled = !!oidcDiscoveryEndpoint;
  const storeType = getStoreType();
  const sqlitePath = process.env.SQLITE_PATH ?? './data/fhir.db';

  return {
    nodeEnv,
    port,
    fhirBaseUrl,
    oidcDiscoveryEndpoint,
    smartEnabled,
    storeType,
    sqlitePath,
  };
}

function getPort(): number {
  if (!process.env.PORT || !/^\d+$/.test(process.env.PORT)) {
    throw new Error('PORT environment variable must be set and be a number.');
  }
  return parseInt(process.env.PORT);
}

function getBaseUrl(): URL {
  try {
    return new URL(process.env.BASE_URL ?? '');
  } catch (e) {
    throw new Error('BASE_URL environment variable be a correct URL.', { cause: e });
  }
}

function getOidcDiscoveryEndpoint(): URL | undefined {
  const raw = process.env.OIDC_DISCOVERY_ENDPOINT;
  if (!raw) {
    return undefined;
  }
  try {
    return new URL(raw);
  } catch {
    console.warn('OIDC_DISCOVERY_ENDPOINT is not a valid URL — SMART disabled');
    return undefined;
  }
}

function getStoreType(): 'memory' | 'sqlite' {
  return process.env.STORE_TYPE === 'sqlite' ? 'sqlite' : 'memory';
}
