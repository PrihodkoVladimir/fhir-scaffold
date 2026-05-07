import { type FhirConfig } from './config';
import { createStore } from './infra';
import { createFhirDispatcher } from './dispatcher';

export { type FhirConfig } from './config';
export { type FhirResult, forbidden, jsonResult } from './fhirResult';
export { type CompartmentChecker, type CompartmentResult, FhirCompartmentChecker } from './compartment';

export function bootstrap(config: FhirConfig) {
  const store = createStore(config.store);
  return { dispatch: createFhirDispatcher(store, config), store };
}
