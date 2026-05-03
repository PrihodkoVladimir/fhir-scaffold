import { type FastifyInstance, type FastifyReply } from 'fastify';
import { type AppConfig } from '../config';
import { type FhirResult, type FhirConfig, createFhirDispatcher } from '../fhir';
import { createStore } from '../fhir/infra';
import { smartAuthHook } from '../middleware/smartAuth';

export async function fhirPlugin(
  fastify: FastifyInstance,
  options: { config: AppConfig },
): Promise<void> {
  const { config } = options;

  const fhirConfig: FhirConfig = config.storeType === 'sqlite'
    ? {
        storeType: 'sqlite',
        sqlitePath: config.sqlitePath,
        baseUrl: config.fhirBaseUrl,
        smartEnabled: config.smartEnabled,
        oidcDiscoveryEndpoint: config.oidcDiscoveryEndpoint,
      }
    : {
        storeType: 'memory',
        baseUrl: config.fhirBaseUrl,
        smartEnabled: config.smartEnabled,
        oidcDiscoveryEndpoint: config.oidcDiscoveryEndpoint,
      };

  const dispatch = createFhirDispatcher(createStore(fhirConfig), fhirConfig);

  fastify.addContentTypeParser(
    /^application\/fhir\+json/,
    { parseAs: 'string' },
    (_req, body, done) => done(null, body),
  );

  if (config.smartEnabled) {
    fastify.addHook('onRequest', smartAuthHook);
  }

  fastify.all('/*', async (req, reply) => {
    const request = {
      method: req.method,
      url: req.url,
      body: req.body as string,
      headers: Object.fromEntries(
        Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v])
      ) as Record<string, string | undefined>
    };
    const result = await dispatch(request);
    applyFhirResponse(reply, result);
  });
}

function applyFhirResponse<T>(reply: FastifyReply, result: FhirResult<T>): void {
  reply.status(result.status);

  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      reply.header(k, v);
    }
  }

  reply.send(result.body);
}
