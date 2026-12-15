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
| `MONGO_URI` | QueryLens application database URI (users/history only) | `mongodb://127.0.0.1:27017/querylens` |
| `JWT_SECRET` | Secret of at least 32 bytes used to sign tokens | Generate a unique secret |
| `JWT_EXPIRES_IN` | JWT lifetime accepted by `jsonwebtoken` | `1h` |
| `BCRYPT_SALT_ROUNDS` | bcrypt work factor (10–15) | `12` |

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
