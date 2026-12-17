# QueryLens

**Analyze real MongoDB query plans. Find potential bottlenecks. Evaluate index
ideas—with read-only safeguards.**

QueryLens is a developer tool for inspecting read-only queries against MongoDB
Atlas databases. It executes structured queries and real MongoDB
`executionStats` explains, normalizes plan details, and offers heuristic index
candidates. It does not create indexes or claim that a recommendation will
improve performance.

## Problem statement

Application queries can become slow as data and workloads change. Developers
need visibility into what MongoDB actually examined and which stages and
indexes the query planner used, without relying on fabricated dashboard metrics
or granting a tool permission to mutate their data.

QueryLens connects to a developer-authorized Atlas target, runs bounded
read-only operations, and stores only sanitized analysis summaries in its own
application database.

## Features

- JWT registration, login, and authenticated routes.
- Temporary Atlas target connections with Atlas-host and DNS checks.
- Database, collection, and index browsing.
- Structured JSON workbench for `find`, `countDocuments`, and read-only
  aggregation.
- Bounded query execution and real `executionStats` explain reports.
- Plan stage parsing and cautious Equality-Sort-Range index candidates.
- Owner-scoped analysis history, deletion, and factual report comparisons.
- Copyable suggested index commands; no automatic index creation or deletion.

These features are implemented in the repository. Live Atlas and deterministic
test coverage is described in the testing sections below; production deployment
is not considered complete until the deployment checklist is performed with
your own Vercel, Render, and Atlas accounts.

## Architecture

```mermaid
flowchart LR
    Browser[Browser: React application]
    Vercel[Vercel: static Vite frontend]
    Render[Render: Express API]
    AppDB[(MongoDB Atlas: QueryLens application database)]
    Target[(MongoDB Atlas: user-selected target database)]

    Browser --> Vercel
    Vercel -->|HTTPS JSON API + JWT| Render
    Render -->|Mongoose: users and sanitized history| AppDB
    Render -->|MongoDB Node.js Driver: temporary, read-only sessions| Target
```

The application database and target database are separate responsibilities.
`MONGO_URI` is used only by Mongoose for QueryLens accounts and analysis
history. Target URIs are supplied for a session, held by the backend connection
manager in memory, and never stored as application data or browser storage.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React, Vite, JavaScript ES modules, Tailwind CSS, React Router, Monaco Editor |
| Backend | Node.js, Express, JavaScript ES modules |
| QueryLens data | MongoDB Atlas through Mongoose |
| Target data | MongoDB Node.js Driver |
| Authentication | JWT and bcrypt |
| Deployment targets | Vercel (frontend), Render (API), MongoDB Atlas (application data) |

## Folder structure

```text
client/
  src/
    components/{analysis,charts,common,editor,layout}/
    context/
    hooks/
    pages/
    services/
    utils/
  tests/
  vercel.json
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
render.yaml
README.md
```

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

In Vercel, set `VITE_API_URL` to the Render service HTTPS URL ending in `/api`.
Vite embeds this value at build time; redeploy after changing it. The frontend
does not need database credentials or the JWT signing secret.

### `server/.env`

| Variable | Description | Example |
| --- | --- | --- |
| `PORT` | Port used by the API server; Render supplies this automatically | `5000` locally |
| `NODE_ENV` | Runtime environment | `development` |
| `CLIENT_ORIGIN` | One exact frontend origin allowed by CORS, without a path or trailing slash | `http://localhost:5173` |
| `MONGO_URI` | QueryLens application database URI (users/history only) | `mongodb://127.0.0.1:27017/querylens` locally |
| `JWT_SECRET` | Secret of at least 32 bytes used to sign tokens | Generate a unique random secret |
| `JWT_EXPIRES_IN` | JWT lifetime accepted by `jsonwebtoken` | `1h` |
| `BCRYPT_SALT_ROUNDS` | bcrypt work factor (10–15) | `12` |
| `ATLAS_TEST_URI` | Optional local-only URI for live integration tests; not a production setting | Leave empty unless testing |

`server/.env.example` contains local development values only. Never commit
actual `.env` files or put secrets in Vercel frontend variables. Render's
`render.yaml` generates `JWT_SECRET` and prompts for `MONGO_URI` and
`CLIENT_ORIGIN`.

## API overview

All versioned endpoints below require a bearer token except registration and
login. The target connection manager is temporary and server-side.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Render liveness health check |
| `POST` | `/api/v1/auth/register` | Register a QueryLens user |
| `POST` | `/api/v1/auth/login` | Authenticate and issue a JWT |
| `GET` | `/api/v1/auth/me` | Load the authenticated profile |
| `POST` / `GET` / `DELETE` | `/api/v1/connections/...` | Test, explore, and disconnect a target database |
| `POST` | `/api/v1/queries/execute` | Execute a bounded read-only query |
| `POST` | `/api/v1/queries/explain` | Return a real executionStats plan |
| `POST` | `/api/v1/queries/analyze` | Analyze a plan and save sanitized history |
| `GET` / `DELETE` | `/api/v1/analysis/...` | List, retrieve, compare, or delete owned reports |

`src/app.js` configures Express independently of `src/server.js`, which
validates runtime configuration, connects to the application database, and
starts listening on Render's injected `PORT`.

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

## Security considerations

- The API accepts a single exact `CLIENT_ORIGIN`; use the production Vercel
  origin, not `*`. Preview deployments on other origins will not pass CORS
  unless you deliberately change the backend configuration.
- JWTs are signed with `HS256`, require the configured issuer and audience,
  expire, and are checked against the current user. Passwords are bcrypt
  hashes, never returned as user fields.
- Target connections accept Atlas SRV hostnames, check SRV/A records for
  private or reserved IP addresses, require TLS, use connection timeouts, and
  are not persisted. DNS validation cannot eliminate rebinding before the
  driver's own DNS resolution; enforce outbound network policy as well.
- Queries are structured JSON and restricted to read-only operations. Result
  count, response bytes, pipeline stages, and execution time are bounded.
  QueryLens never sends user-provided database commands.
- Analysis history is owner-scoped and stores sanitized metrics, stage names,
  index usage, and recommendations—not raw filter values, returned documents,
  execution plans, or target credentials.
- API rate limits use in-process memory. Production multi-instance deployments
  require a shared rate-limit store; the supplied Render configuration
  deliberately uses one instance.
- Use HTTPS for deployed frontend and API. Do not put credentials in frontend
  variables, source files, screenshots, issue reports, or logs.

## Deployment guide

The repository includes [render.yaml](./render.yaml)
for the API and [vercel.json](./client/vercel.json)
for client-side route fallback. Provider accounts, service domains, Atlas
credentials, IP access lists, and final deployment verification must be
configured by the operator.

### 1. Prepare the MongoDB Atlas application database

1. Create or choose a MongoDB Atlas cluster for QueryLens application data.
   Keep it separate from databases users connect as analysis targets.
2. Create a dedicated database user with the built-in `readWrite` role on the
   QueryLens application database (for example, `querylens`) only. This is
   needed for user and history persistence and Mongoose-managed indexes; do
   not grant `atlasAdmin`, `root`, or cluster-wide administration.
3. Configure Atlas Network Access to allow the Render service's outbound IP
   addresses. Prefer static outbound IPs where available. Do not use
   `0.0.0.0/0` for production.
4. Keep the resulting application URI private. It belongs in Render's
   `MONGO_URI`, including the application database name, not in Vercel or
   `ATLAS_TEST_URI`.

### 2. Create the Vercel frontend

1. Import the repository into Vercel and set **Root Directory** to `client`.
2. Use the Vite framework preset, `npm run build`, and `dist` as the output
   directory. `client/vercel.json` sends app routes to `index.html` so React
   Router report/history URLs work on direct loads.
3. Deploy once and note the production origin, such as
   `https://<your-project>.vercel.app`. At this point the frontend API URL
   still needs to be configured before the app can use the deployed backend.

### 3. Deploy the Render API

1. In Render, create a Blueprint from the repository root and use `render.yaml`.
   It defines a Node web service rooted at `server`, installs with `npm ci`,
   starts with `npm start`, and uses `/api/health` for the Render health check.
2. When prompted, set `CLIENT_ORIGIN` to the exact Vercel production origin:
   scheme and host only, with no path or trailing slash.
3. Set `MONGO_URI` to the private Atlas application database URI. Render
   generates `JWT_SECRET`; keep it private and at least 32 bytes. The Blueprint
   sets `NODE_ENV=production`, `JWT_EXPIRES_IN=1h`, and
   `BCRYPT_SALT_ROUNDS=12`.
4. Do not set a fixed `PORT`; Render injects it. The server binds to
   `process.env.PORT` and falls back to `5000` for local development.
5. Keep the service at one instance. Target connections are held in process
   memory and cannot be shared across Render instances.
6. Configure Atlas Network Access for the Render egress IPs before expecting
   the service to pass its health check; startup connects to `MONGO_URI`
   before listening.

The Render health endpoint is `GET /api/health`. It confirms the API process is
serving requests. The server does not begin listening until its Mongoose
application-database connection has succeeded.

### 4. Point Vercel at Render

In Vercel Project Settings → Environment Variables, set **Production**
`VITE_API_URL` to the Render HTTPS API base URL ending in `/api`, for example
`https://<your-render-service>.onrender.com/api`. Do not include an endpoint
suffix such as `/health` or `/v1`. Redeploy the frontend after setting or
changing this build-time variable.

The Render `CLIENT_ORIGIN` must match the Vercel production domain exactly.
Vercel preview domains are not automatically allowed by this single-origin
CORS configuration; use the production domain for end-to-end testing or make a
deliberate, reviewed CORS configuration change.

### 5. Configure user target databases

Each user must authorize the backend to access their Atlas target cluster:

- Create a dedicated Atlas database user with the built-in `read` role only on
  the database(s) they want to analyze. Avoid write roles and administrative
  roles.
- The database explorer requests only authorized database names
  (`authorizedDatabases: true`) and reads collections/index metadata. Query
  operations are `find`, `countDocuments`, and read-only aggregation.
- Add the Render service's outbound IPs to that target cluster's Atlas Network
  Access list. This is configured by the target database owner; QueryLens
  cannot override Atlas network access controls.
- The URI is entered at the backend connection endpoint and is not saved by
  QueryLens. A service restart clears the in-memory connection; the user must
  reconnect.

### 6. Production smoke test

1. Request `https://<your-render-service>.onrender.com/api/health` and verify a
   successful JSON health response.
2. Register and sign in through the Vercel production site.
3. Connect an authorized test Atlas target, browse a database/collection, and
   inspect its indexes.
4. Run a bounded read query, request Explain, and run Analyze. Verify the
   history record appears, then open and compare reports.
5. Restart/redeploy the Render service and verify the UI reports that the
   target connection is no longer active and offers a way to reconnect.
6. Verify the deployed API only returns the configured
   `Access-Control-Allow-Origin` value for the Vercel production origin.

## Screenshots

No product screenshots are currently committed. Add current, non-sensitive
screenshots here after deployment; do not capture connection URIs, credentials,
private documents, or personal account data.

## Known limitations

- Target connections and rate-limit counters are in memory. A backend restart,
  idle timeout, or request reaching another instance can require reconnecting.
- The Render Blueprint intentionally configures one instance; scaling requires
  redesigning target-connection affinity/storage and using shared rate-limit
  storage.
- DNS host validation and private/reserved IP checks reduce SSRF risk but do
  not close the DNS rebinding window. Network-level egress restrictions remain
  necessary for public deployment.
- Explain metrics are server execution measurements, not end-to-end latency.
- Index recommendations are heuristics, not performance guarantees. Data
  distribution, selectivity, workload, and planner decisions matter.
- Live Atlas tests require `ATLAS_TEST_URI` and an accessible test cluster.
  CI/unit tests do not create or alter target indexes.
- Deployment is not verified until provider-specific secrets, Atlas network
  access, and production smoke tests have been completed.

## Future roadmap

These are ideas, not implemented features: shared/external session storage for
horizontal scaling, distributed rate limiting, connection affinity or secure
session brokering, richer workload-aware comparison, and operator-configurable
network egress controls.
