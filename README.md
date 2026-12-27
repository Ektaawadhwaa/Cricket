# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre with authentication, sequenced
ball delivery, predictions, chat, Ask the match, and WebSocket replay.

## Stack

- Frontend: React, Vite, React Router, Tailwind CSS
- Backend: Node.js, Express, WebSockets (`ws`)
- Database: PostgreSQL through Prisma
- AI: Gemini with grounded keyword fallbacks

## Setup

1. Install Node.js 20 or newer.
2. Copy `backend/.env.example` to `backend/.env`.
3. Copy `frontend/.env.example` to `frontend/.env`.
4. Start PostgreSQL and set `DATABASE_URL` and `DIRECT_URL`.
5. Install dependencies:

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npm run seed
npm run dev
```

In another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`.

`GEMINI_API_KEY` is optional. Missing or unavailable AI providers use the
existing fallbacks. If AI chat moderation is unavailable, chat uses a local
basic abuse filter and indicates this in the Chat tab. `CORS_ORIGIN` must
include the frontend origin.

Optional AI commentary environment variables:

- `AI_COMMENTARY_BATCH_SIZE` (default `5`)
- `AI_COMMENTARY_BATCH_DELAY_MS` (default `10000`)
- `AI_COMMENTARY_DAILY_CAP` (default `500`)

## Database migrations

During development use `npm run prisma:migrate`. For a deployed database use
`npm run prisma:deploy`.

Seed an admin:

```bash
cd backend
npm run seed
```

The seeded credentials are configured by `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and
`ADMIN_NAME` in `backend/.env`.

## Tests

Backend unit tests (`JWT_SECRET` must be set in your environment):

```bash
cd backend
npm test
```

PostgreSQL integration tests (test database only):

```bash
cd backend
npm run test:integration
```

Set `DATABASE_URL`/`DIRECT_URL` to a disposable test database before running
integration tests. Do not run them against production.

Frontend build:

```bash
cd frontend
npm run build
```

## API

- `GET /api/health`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:id`
- `GET /api/matches/:id/scorecard`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin)

Prediction submissions contain `innings`, `over`, and `bucket`
(`0-5`, `6-10`, or `11+`). Authorization uses `Authorization: Bearer <token>`.

## WebSocket

Connect to `/ws?matchId=<id>` for live-only delivery (no history replay). To replay missed deliveries,
connect with `&since=<lastSeq>` (or `&since=0` for full history). Ball messages have `type: "ball"` and an
increasing integer `seq`; replayed messages are sent in sequence before live
delivery resumes.

Chat, prediction changes and prediction results are also broadcast as typed
WebSocket events.

## Architecture

- `backend/src/routes` contains HTTP endpoints.
- `backend/src/lib` contains cricket, prediction, AI and Prisma helpers.
- `backend/src/simulator` generates the always-live demo match.
- `backend/src/ws/hub.js` manages live fan-out and replay.
- `frontend/src` contains the React UI, API client and WebSocket hook.

The backend stores deliveries, users, innings and predictions in PostgreSQL.
The WebSocket hub broadcasts events; reconnecting clients replay missed ball
rows and then receive live events without duplicates.

## Deployment

Run PostgreSQL, apply migrations, set backend environment variables, seed the
admin account, start `backend/src/server.js`, then build and serve the Vite
frontend with its API and WebSocket origins configured. Terminate TLS at the
deployment proxy and keep secrets server-side.
