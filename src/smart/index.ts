import { createRemoteJWKSet } from 'jose';
import { type ResultAsync } from 'neverthrow';
import { type CompartmentChecker } from '../fhir';
import { type SmartConfig } from './config';
import { fetchOidcDiscovery } from './oidcDiscovery';
import { makeSmartAuthHook } from './smartAuth';
import { createSmartDispatch, type DispatchFn } from './dispatch';

export { type DispatchFn } from './dispatch';

export function bootstrapSmart(
  endpoint: URL,
  fhirBaseUrl: URL,
  fhirDispatch: DispatchFn,
  checker: CompartmentChecker,
): ResultAsync<{ dispatch: DispatchFn; authHook: ReturnType<typeof makeSmartAuthHook> }, string> {
  return fetchOidcDiscovery(endpoint).map(({ jwksUri, issuer, authorizationEndpoint, tokenEndpoint }) => {
    const smartConfig: SmartConfig = {
      issuer,
      authorization_endpoint: authorizationEndpoint,
      token_endpoint: tokenEndpoint,
      jwks_uri: jwksUri.href,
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
    const jwksKeySet = createRemoteJWKSet(jwksUri);
    const authHook = makeSmartAuthHook(jwksKeySet, { issuer, audience: fhirBaseUrl.href });
    const dispatch = createSmartDispatch(fhirDispatch, checker, smartConfig, fhirBaseUrl.pathname);
    return { dispatch, authHook };
  });
}
