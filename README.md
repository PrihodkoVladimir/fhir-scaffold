# fhir-scaffold

FHIR R4 server scaffold.

## Commands

```bash
yarn install        # Install dependencies
yarn dev            # Start with hot-reload → http://localhost:3000
yarn build          # Compile TypeScript → dist/
yarn start          # Run compiled output
yarn test           # Run Jest
yarn lint           # ESLint
yarn format         # Prettier (write)
yarn graph          # Dependency graph → stdout (dot format)
yarn graph:files    # File-level dep graph → graph-files.svg (requires Graphviz)
yarn graph:archi    # Folder-level dep graph → graph-archi.svg
```

The included HTTP request collection requires the VS Code **REST Client** extension.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP listen port |
| `BASE_URL` | `http://localhost:3000` | Public base URL; FHIR base is `BASE_URL/fhir` |
| `OIDC_DISCOVERY_ENDPOINT` | (none) | URL of the OIDC `.well-known/openid-configuration` endpoint. Absent disables SMART on FHIR. |

## Supported operations

| Operation | Endpoint |
|---|---|
| Search | `GET /fhir/{ResourceType}?param=value` |
| Create | `POST /fhir/{ResourceType}` |
| Read | `GET /fhir/{ResourceType}/{id}` |
| Version read | `GET /fhir/{ResourceType}/{id}/_history/{vid}` |
| Update | `PUT /fhir/{ResourceType}/{id}` |
| Delete | `DELETE /fhir/{ResourceType}/{id}` |
| History | `GET /fhir/{ResourceType}/{id}/_history` |
| Transaction | `POST /fhir/` (Bundle resource) |
| Capability | `GET /fhir/metadata` |
| SMART config | `GET /fhir/.well-known/smart-configuration` (when OIDC configured) |

## Architecture

The server is divided into three modules:

- `fhir/` is the domain layer. It has no HTTP framework dependencies and expresses all FHIR operations as pure request/response values.
- `fastify/` is the adapter layer. It is the only module that imports from Fastify and translates domain routes into HTTP handlers.
- `smart/` handles SMART on FHIR concerns: OIDC discovery, JWKS-backed token validation, and scope enforcement.

The resource store is pluggable. An abstract interface is defined in the domain; the current implementations are in-memory and SQLite. New resource types are registered in a central search parameter registry; routes and CapabilityStatement entries are generated from it at startup.

## Status

**Completed**

- CRUD: resource identity, logical delete, versioning, and ETag support
- Search: string, token, date, and reference parameter matching
- Transaction: Bundle processing with urn:uuid resolution
- Metadata: CapabilityStatement generated from registered search parameters
- SMART on FHIR: OIDC discovery, JWKS-backed JWT validation, and scope enforcement
- SQLite store: persistent storage as an alternative to the in-memory default

**Planned**

- Conformance testing against [Inferno](https://inferno.healthit.gov) or [Touchstone](https://touchstone.aegis.net)
