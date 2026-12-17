# QueryLens

QueryLens is a MongoDB query performance analyzer. This repository contains a
Vite/React frontend and an independently runnable Express API.

## Requirements

- Node.js 20.19+ or 22.12+
- npm 10+

## Getting started

Install dependencies and create local environment files:

```bash
cd client && npm install && cp .env.example .env
cd ../server && npm install && cp .env.example .env
```

Run the applications in separate terminals from the repository root:

```bash
npm --prefix server run dev
npm --prefix client run dev
```

The frontend is available at <http://localhost:5173> and the API health check
at <http://localhost:5000/api/health>.

Production build for the frontend:

```bash
npm --prefix client run build
```

Run frontend utility tests:

```bash
npm --prefix client test
```

The client uses React Router and calls the API configured by `VITE_API_URL`.
Use an `http://` URL locally and the deployed HTTPS API URL in production.
Register or sign in against the real API; the JWT is held in browser local
storage and removed on sign-out or an expired/invalid session. Target connection
URIs are sent only to the backend and are not persisted by the browser.

The authenticated interface includes:

- **Dashboard** — latest saved analysis measurements and connection state.
- **Connections** — test an Atlas URI, browse databases/collections, inspect
  indexes, and disconnect.
- **Workbench** — execute supported read-only structured JSON queries and run
  actual `executionStats` analysis.
- **History** — inspect, sort, paginate, compare, and delete owned reports.
- **Analysis reports** — inspect measured execution metrics, plan observations,
  potential bottlenecks, and heuristic index suggestions. Suggested index
  commands can be copied but are never run automatically.

The workbench uses Monaco for structured JSON (not arbitrary shell or
JavaScript). **Execute** returns bounded query results, **Explain** displays the
real execution plan without saving a report, and **Analyze** normalizes the
execution statistics and saves the report to history. Query validation,
execution, and result limits remain on the server.

## Environment variables

### `client/.env`

| Variable | Description | Example |
| --- | --- | --- |
| `VITE_API_URL` | Base URL for the QueryLens API | `http://localhost:5000/api` |

### `server/.env`

| Variable | Description | Example |
| --- | --- | --- |
| `PORT` | Port used by the API server | `5000` |
| `NODE_ENV` | Runtime environment | `development` |
| `CLIENT_ORIGIN` | Exact browser origin allowed by CORS | `http://localhost:5173` |
| `MONGO_URI` | QueryLens application database URI (users/history only) | `mongodb://127.0.0.1:27017/querylens` |
| `JWT_SECRET` | Secret of at least 32 bytes used to sign tokens | Generate a unique secret |
| `JWT_EXPIRES_IN` | JWT lifetime accepted by `jsonwebtoken` | `1h` |
| `BCRYPT_SALT_ROUNDS` | bcrypt work factor (10–15) | `12` |
| `ATLAS_TEST_URI` | Optional local-only Atlas URI for the live integration test | Leave empty unless testing |

Never commit `.env` files. The example files contain local development values
only; replace them with deployment-specific configuration when deploying.

## Project structure

```text
client/
  src/
    assets/
    components/{analysis,charts,common,editor,layout}/
    context/
    hooks/
    pages/
    services/
    utils/
server/
  src/
    analyzer/
    config/
    controllers/
    middleware/
    models/
    routes/
    services/
    utils/
    validators/
  tests/
```

The API is split between `src/app.js` (Express configuration) and
`src/server.js` (process startup), so the application can be imported without
starting a listener.

## Authentication API

`MONGO_URI` connects only to QueryLens's application database, which stores
users and analysis history. It is not the external MongoDB target a user may
analyze in a later phase. Set `JWT_SECRET` to a unique random value of at least
32 bytes before starting the API. Authentication routes are rate limited.
Passwords must be 8–72 UTF-8 bytes.

### Register

```http
POST /api/v1/auth/register
Content-Type: application/json

{
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "password": "correct-horse-42"
}
```

Successful registration returns `201` with a public user profile and bearer
token. The password hash is never included.

### Login

```http
POST /api/v1/auth/login
Content-Type: application/json

{
  "email": "ada@example.com",
  "password": "correct-horse-42"
}
```

Successful login returns `200` with the same `{ user, token }` data shape.

### Current user

```http
GET /api/v1/auth/me
Authorization: Bearer <token>
```

Successful response:

```json
{
  "success": true,
  "message": "Authenticated user loaded.",
  "data": {
    "user": {
      "id": "65f...",
      "name": "Ada Lovelace",
      "email": "ada@example.com",
      "createdAt": "2026-12-15T12:00:00.000Z"
    }
  }
}
```

Invalid or expired tokens return `401`; invalid request fields return `400`;
duplicate registration returns `409`.

## External MongoDB Atlas connections

Target connections use the official MongoDB Node.js Driver and are entirely
separate from Mongoose and `MONGO_URI`. Authenticated connection endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/connections/test` | Test and register a target connection. JSON body: `{ "uri": "mongodb+srv://..." }` |
| `GET` | `/api/v1/connections/databases` | List databases |
| `GET` | `/api/v1/connections/collections?database=<name>` | List collections |
| `GET` | `/api/v1/connections/indexes?database=<name>&collection=<name>` | Inspect indexes |
| `DELETE` | `/api/v1/connections/current` | Close the current target connection |

Send `Authorization: Bearer <token>` on every request. The test endpoint only
accepts SRV URIs with a host under `mongodb.net`, verifies all SRV targets
resolve to public unicast IP addresses, enforces TLS certificate validation,
then verifies the connection with a ping before keeping it. Responses never
include the supplied URI or credentials. The app only issues metadata reads
after connection (database listing, collection listing, index listing).

One target connection per user and 100 total process-local target connections
are allowed. Connections close after 15 minutes without activity and when the
API receives a graceful shutdown signal. Driver connection, server-selection,
socket, and wait-queue timeouts are bounded. Configure the Atlas network access
list to permit only the backend's egress IPs; the target database user's roles
should be read-only.

The connection manager is intentionally in memory. On Render restarts or
deployments, all active connections are lost and users must reconnect. With
multiple server instances, each instance has independent connection state, so
subsequent requests may reach an instance that does not own the connection.
Use a single API instance for this MVP, or add connection affinity and a secure
shared connection broker before scaling. DNS is checked before connecting, but
DNS checks cannot eliminate rebinding between validation and the driver's own
SRV resolution; production deployments should additionally enforce outbound
network egress restrictions.

### Connection endpoint examples

```http
POST /api/v1/connections/test
Authorization: Bearer <token>
Content-Type: application/json

{
  "uri": "mongodb+srv://<user>:<password>@cluster0.example.mongodb.net/sample"
}
```

Successful test response (`201`):

```json
{
  "success": true,
  "message": "MongoDB Atlas connection tested and registered.",
  "data": {
    "connected": true,
    "idleTimeoutMs": 900000
  }
}
```

```http
GET /api/v1/connections/collections?database=sample
Authorization: Bearer <token>
```

```http
GET /api/v1/connections/indexes?database=sample&collection=events
Authorization: Bearer <token>
```

```http
DELETE /api/v1/connections/current
Authorization: Bearer <token>
```

To run the live integration test, place a test-only Atlas SRV URI in the
ignored `server/.env` as `ATLAS_TEST_URI`, then run
`npm --prefix server run test:atlas`. The deterministic unit/API suite runs with
`npm --prefix server test`; the live Atlas test is kept separate from it because
remote cluster availability is external to the test environment. It verifies
the authenticated connection test, database and collection browsing, index
inspection, and disconnect endpoints against the Atlas URI without printing
credentials. Never use `MONGO_URI` for a target cluster; it is reserved for
QueryLens application data.

## Read-only query execution

`POST /api/v1/queries/execute` requires a bearer token and an active target
connection. It accepts structured JSON only; there is no shell, JavaScript,
command, or write-operation interface.

Example `find` request:

```http
POST /api/v1/queries/execute
Authorization: Bearer <token>
Content-Type: application/json

{
  "database": "shop",
  "collection": "orders",
  "operation": "find",
  "filter": { "status": "delivered" },
  "projection": { "customerId": 1, "createdAt": 1 },
  "sort": { "createdAt": -1 },
  "limit": 20
}
```

`countDocuments` accepts `database`, `collection`, `operation`, and an optional
`filter`. `aggregate` accepts those common names plus a read-only `pipeline`
and optional result `limit`:

```json
{
  "database": "shop",
  "collection": "orders",
  "operation": "aggregate",
  "pipeline": [
    { "$match": { "status": "delivered" } },
    { "$group": { "_id": "$status", "count": { "$sum": 1 } } }
  ],
  "limit": 20
}
```

Each operation is capped at 5 seconds. `find` and aggregate return at most 100
documents and 1 MB of JSON results; `limit` cannot exceed 100. Responses
include `operation`, `results`/`count`, and a `truncated` flag when applicable.
Aggregate pipelines are limited to 20 stages, run with `allowDiskUse: false`,
and cannot use `$out`, `$merge`, `$where`, `$function`, `$accumulator`, or
unsupported stages. Query filters use a restricted operator allowlist. The
live Atlas integration test executes all three operations against an accessible
non-system collection without printing returned documents.

## Explain and analyze

`POST /api/v1/queries/explain` and `POST /api/v1/queries/analyze` accept the
same structured request formats as query execution and require an active,
authenticated target connection. Both issue a real MongoDB Driver explain
command with `executionStats` verbosity and a server-side time limit.

The explain endpoint returns the driver plan (capped at 1 MB). The analyze
endpoint returns normalized execution time, documents/keys examined, documents
returned, examined ratio, scan type, nested winning plan, execution stages,
index names, sort stages, and rejected plans when present. Missing metrics are
`null`; an examined ratio is `null` when no documents were returned. Reported
`executionTimeMs` is MongoDB server execution time, not end-to-end network
latency. The analyzer does not label a query bad based on any single metric.

The analyze response also includes `indexRecommendations`, derived from the
structured query, actual winning plan, and current collection index
definitions. For simple filters it classifies equality and range predicates,
orders compound candidates using Equality-Sort-Range (ESR), and checks for
matching or compatible existing key patterns. A blocking sort is distinguished
from a requested aggregation `$sort`, so an index is not suggested merely
because a pipeline contains that stage. Complex aggregation pipelines and
logical filters outside the supported rules are marked `not_evaluated`.

Recommendations are heuristic candidates, not verified optimizations.
Selectivity, data distribution, workload, and the query planner affect whether
an index helps. `potentiallyRedundantIndexes` only flags ordinary indexes that
are strict prefixes of longer ordinary indexes; this is advisory and does not
account for every workload or operational constraint. QueryLens never creates
or deletes indexes.

## Analysis history and comparison

Successful calls to `POST /api/v1/queries/analyze` save the normalized report
in the QueryLens application database and return its `historyId`. The stored
record includes the database and collection names, operation, metric values,
execution stages, index usage, and sanitized recommendations. Query summaries
contain field counts and aggregation stage names only; raw filter values,
returned documents, execution plans, and target connection strings are not
stored. The connection label is the generic `Atlas target connection`.

All history routes require a bearer token and scope every lookup, comparison,
list, and deletion to the authenticated user:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/analysis/history?page=1&limit=20&sortBy=createdAt&sortOrder=desc` | List paginated history |
| `GET` | `/api/v1/analysis/:id` | Fetch one owned report |
| `GET` | `/api/v1/analysis/compare?before=<id>&after=<id>` | Compare two owned reports |
| `DELETE` | `/api/v1/analysis/:id` | Delete one owned report |

History sorting supports `createdAt`, `executionTimeMs`, `docsExamined`,
`docsReturned`, and `keysExamined`; page sizes are capped at 100. Comparisons
include signed metric differences, stage changes, and index usage changes.
They do not label a query as improved: compare equivalent queries and data
conditions, and treat lower measurements as evidence to assess rather than a
guarantee.
