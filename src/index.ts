import 'dotenv/config';
import Fastify from 'fastify';
import { fhirPlugin } from './fastify/plugin';
import { config } from './config';
const fastify = Fastify({
  logger: config.nodeEnv === 'production'
    ? { level: 'info' }
    : {
      level: 'debug',
      transport: {
        targets: [
          {
            target: 'pino-pretty',
            options: {
              colorize: true,
              ignore: 'pid,hostname',
            },
          },
        ],
      },
    },
  routerOptions: {
    ignoreTrailingSlash: true,
  },
});

fastify.register(fhirPlugin, {
  prefix: config.fhirBaseUrl.pathname,
  config,
});

fastify.listen({ port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});

export default fastify;
