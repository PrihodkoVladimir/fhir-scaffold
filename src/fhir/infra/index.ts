import { type StoreConfig } from '../config';
import { type ResourceStore } from '../ResourceStore';
import { SEARCH_PARAM_REGISTRY } from '../searchParams';
import { InMemoryResourceStore } from './InMemoryResourceStore';
import { SqliteResourceStore } from './SqliteResourceStore';

export function createStore(config: StoreConfig): ResourceStore {
  switch (config.storeType) {
    case 'memory':
      return new InMemoryResourceStore(SEARCH_PARAM_REGISTRY);
    case 'sqlite':
      return new SqliteResourceStore(config.sqlitePath, SEARCH_PARAM_REGISTRY);
  }
}
