import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import { type FastifyRequest, type FastifyReply } from 'fastify';
import { type SmartContext } from './scopes';

declare module 'fastify' {
  interface FastifyRequest {
    smartContext?: SmartContext;
  }
}

export type { SmartContext };

export interface SmartAuthOptions {
  issuer: string;
  audience: string;
}

export function makeSmartAuthHook(jwksKeySet: JWTVerifyGetKey, options: SmartAuthOptions) {
  const { issuer, audience } = options;

  return async function smartAuthHook(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return reply
        .status(401)
        .header('WWW-Authenticate', 'Bearer realm="fhir"')
        .send({
          resourceType: 'OperationOutcome',
          issue: [{ severity: 'error', code: 'security', diagnostics: 'Missing Bearer token' }],
        });
    }

    const token = authHeader.slice(7);
    try {
      const { payload } = await jwtVerify(token, jwksKeySet, { algorithms: ['RS256'], issuer, audience });
      if (typeof payload.sub !== 'string') {
        return reply
          .status(401)
          .header('WWW-Authenticate', 'Bearer realm="fhir", error="invalid_token"')
          .send({
            resourceType: 'OperationOutcome',
            issue: [{ severity: 'error', code: 'security', diagnostics: 'Missing or invalid subject claim' }],
          });
      }
      request.smartContext = {
        sub: payload.sub,
        scopes: typeof payload.scope === 'string' ? payload.scope.split(' ') : [],
        patientId: typeof payload.patient === 'string' ? payload.patient : undefined,
      };
    } catch {
      return reply
        .status(401)
        .header('WWW-Authenticate', 'Bearer realm="fhir", error="invalid_token"')
        .send({
          resourceType: 'OperationOutcome',
          issue: [{ severity: 'error', code: 'security', diagnostics: 'Invalid or expired token' }],
        });
    }
  };
}
