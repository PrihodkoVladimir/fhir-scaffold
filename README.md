# fhir-scaffold

FHIR R4 server scaffold. TypeScript/Node.js, no FHIR SDK.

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
| `OIDC_DISCOVERY_ENDPOINT` | — | Optional. SMART on FHIR: URL of the OIDC `.well-known/openid-configuration` endpoint. Absent → SMART disabled |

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

Request path: `src/index.ts` → `fastify/plugin.ts` (`fhirPlugin`) → `fhir/router.ts` (`buildFhirRoutes`) → route handler → `applyFhirResponse`.

`fhir/` has zero framework imports — it expresses routes as plain `FhirRoute` objects (`FhirRequest` in, `FhirResult` out). `fastify/plugin.ts` is the single seam that adapts these to Fastify.

The store is an in-memory `Map` behind a `ResourceStore` interface. To add a persistent store: implement `ResourceStore` and pass it into `fhirPlugin` in `src/index.ts`. Search params are matched at query time, not indexed at write time.

Transactions are atomic in intent; rollback is best-effort without a database transaction.

## Adding a new resource type

1. Add search param definitions to `src/fhir/searchParams.ts` (`SEARCH_PARAM_REGISTRY`).

Routes and `CapabilityStatement` entries are generated from `SEARCH_PARAM_REGISTRY` at startup.

## Stages

| Stage | Status | Notes |
|---|---|---|
| 1 — CRUD | done | Resource identity, logical delete, versioning, ETag |
| 2 — Search | done | String/token/date/reference param matching |
| 3 — Transaction | done | Bundle processing, urn:uuid resolution |
| 4 — Metadata | done | CapabilityStatement auto-generated from registered search params |
| 5 — SMART Auth | stub | Wire up JWT validation; point at Keycloak JWKS endpoint; enforce scopes |
| 6 — SQLite | pending | Replace in-memory store with SQLite-backed version (same interface) |
| 7 — Conformance testing | pending | Run against [Inferno](https://inferno.healthit.gov) or [Touchstone](https://touchstone.aegis.net) |
