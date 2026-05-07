import { type FastifyInstance, type FastifyReply } from 'fastify';
import { type AppConfig } from '../config';
import { type FhirResult, type FhirConfig, bootstrap, FhirCompartmentChecker } from '../fhir';
import { bootstrapSmart, type DispatchFn } from '../smart';

export async function fhirPlugin(
  fastify: FastifyInstance,
  options: { config: AppConfig },
): Promise<void> {
  const { config } = options;

  const { fhirBaseUrl, oidcDiscoveryEndpoint } = config;
  const store =
    config.storeType === 'sqlite'
      ? { storeType: 'sqlite' as const, sqlitePath: config.sqlitePath }
      : { storeType: 'memory' as const };
  const fhirConfig: FhirConfig = { store, fhirBaseUrl };

  const { dispatch: fhirDispatch, store: resourceStore } = bootstrap(fhirConfig);
  const checker = new FhirCompartmentChecker(resourceStore);

  let dispatch: DispatchFn = fhirDispatch;

  fastify.addContentTypeParser(
    /^application\/fhir\+json/,
    { parseAs: 'string' },
    (_req, body, done) => done(null, body),
  );

  if (oidcDiscoveryEndpoint) {
    const result = await bootstrapSmart(oidcDiscoveryEndpoint, fhirBaseUrl, fhirDispatch, checker);
    result.match(
      ({ dispatch: smartDispatch, authHook }) => {
        fastify.addHook('onRequest', authHook);
        dispatch = smartDispatch;
      },
      (err) => {
        console.warn('SMART auth disabled: initialization failed:', err);
      },
    );
  }

  fastify.all('/*', async (req, reply) => {
    const request = {
      method: req.method,
      url: req.url,
      body: req.body as string,
      headers: Object.fromEntries(
        Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v]),
      ) as Record<string, string | undefined>,
      smartContext: req.smartContext,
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
