import { ResultAsync, err, ok, type Result } from 'neverthrow';

export interface OidcDiscovery {
  jwksUri: URL;
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
}

type OidcDoc = {
  jwks_uri?: string;
  issuer?: string;
  authorization_endpoint?: string;
  token_endpoint?: string;
};

const toError = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function fetchOidcDiscovery(endpoint: URL): ResultAsync<OidcDiscovery, string> {
  return ResultAsync.fromPromise(fetch(endpoint), toError)
    .andThen((response) => {
      if (!response.ok) {
        return err(`Failed to fetch OIDC discovery document: ${response.statusText}`);
      }
      return ResultAsync.fromPromise(response.json() as Promise<OidcDoc>, toError);
    })
    .andThen(parseOidcDoc);
}

function parseOidcDoc(doc: OidcDoc): Result<OidcDiscovery, string> {
  if (!doc.jwks_uri) {
    return err('OIDC discovery document is missing jwks_uri');
  }
  if (!doc.issuer) {
    return err('OIDC discovery document is missing issuer');
  }
  if (!doc.authorization_endpoint) {
    return err('OIDC discovery document is missing authorization_endpoint');
  }
  if (!doc.token_endpoint) {
    return err('OIDC discovery document is missing token_endpoint');
  }
  return ok({
    jwksUri: new URL(doc.jwks_uri),
    issuer: doc.issuer,
    authorizationEndpoint: doc.authorization_endpoint,
    tokenEndpoint: doc.token_endpoint,
  });
}
