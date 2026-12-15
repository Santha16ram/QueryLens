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

## Current phase

This initial scaffold provides client-side routing, the Express API shell,
centralized error responses, and a health endpoint. Database connectivity,
authentication, and query analysis will be added in later phases.
