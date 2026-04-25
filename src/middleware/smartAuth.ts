import { type FastifyRequest, type FastifyReply } from 'fastify';

export type FhirScope = string;

export interface SmartContext {
  sub: string;
  scopes: FhirScope[];
  patientId?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    smartContext?: SmartContext;
  }
}

export function hasScope(
  scopes: FhirScope[],
  resourceType: string,
  operation: 'read' | 'write',
): boolean {
  return scopes.some((scope) => {
    const [, resourcePart] = scope.split('/');
    if (!resourcePart) {
      return false;
    }
    const [scopeType, scopeOp] = resourcePart.split('.');
    const typeMatch = scopeType === '*' || scopeType === resourceType;
    const opMatch = scopeOp === '*' || scopeOp === operation;
    return typeMatch && opMatch;
  });
}

// STUB: replace with real JWT validation — see README Stage 5
export async function smartAuthHook(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  request.smartContext = {
    sub: 'anonymous',
    scopes: ['system/*.*'],
    patientId: undefined,
  };

  // --- REAL IMPLEMENTATION (commented out) ---
  // const authHeader = request.headers.authorization;
  // if (!authHeader?.startsWith('Bearer ')) {
  //   return _reply.status(401).send(outcomeResult('error', 'forbidden', 'Missing Bearer token'));
  // }
  // const token = authHeader.slice(7);
  // try {
  //   const decoded = jwt.verify(token, getKey, { algorithms: ['RS256'] }) as JwtPayload;
  //   request.smartContext = {
  //     sub: decoded.sub ?? '',
  //     scopes: (decoded.scope ?? '').split(' '),
  //     patientId: decoded.patient,
  //   };
  // } catch {
  //   return _reply.status(401).send(outcomeResult('error', 'forbidden', 'Invalid token'));
  // }
}
