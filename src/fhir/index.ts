import { type FhirConfig } from './config';
import { createStore } from './infra';
import { createFhirDispatcher } from './dispatcher';

export { type FhirConfig } from './config';
export { type FhirResult } from './fhirResult';

export function bootstrap(config: FhirConfig) {
  return { dispatch: createFhirDispatcher(createStore(config.store), config) };
}
