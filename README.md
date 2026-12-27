# Krikbuzz Live

A mobile-first, real-time cricket match centre featuring an always-live simulated match, ball-by-ball updates, predictions, a leaderboard, fan chat and AI-powered Ask the Match.

## Links

- **Live application:** https://cricket-two-rust.vercel.app/
- **Backend API:** https://https-github-com-ektaawadhwaa-cricket.onrender.com
- **Health check:** https://https-github-com-ektaawadhwaa-cricket.onrender.com/api/health
- **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Features

- **Authentication and roles:** Email/password signup and login using bearer-token authentication. FAN and ADMIN permissions are enforced by the backend.
- **Live match:** Persistent ball events with increasing sequence numbers, live scoreboard and innings scorecard. Overs count legal deliveries only.
- **Realtime updates:** WebSocket fan-out to connected clients. Reconnecting clients can request missed balls using their last processed sequence number.
- **Predictions:** Fans predict the runs scored in the next over using `0-5`, `6-10` or `11+`. The backend enforces prediction locking and one prediction per user, match, innings and over.
- **Leaderboard:** Prediction points are calculated on the backend: 10 points for the correct bucket, 3 for an adjacent bucket and 0 otherwise.
- **Fan chat:** Per-match chat with a limit of 5 messages per 10 seconds and moderation. A local basic filter is used when AI moderation is unavailable.
- **Ask the Match:** AI-assisted question classification with answers computed from stored match data. Unsupported questions are refused rather than answered with invented statistics.
- **AI commentary:** Commentary generation runs asynchronously in batches so it does not block ball persistence or live ball broadcasting. Template commentary remains available when AI is unavailable or quota is exhausted.
- **Innings summary:** Three highlights are selected when an innings ends.
- **Voice Ask:** Voice input is available in browsers that support the required speech-recognition API.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite, React Router, Tailwind CSS |
| Backend | Node.js, Express |
| Realtime | WebSocket using `ws` |
| Database | PostgreSQL, Prisma |
| AI | Google Gemini |
| Frontend hosting | Vercel |
| Backend hosting | Render |
| Database hosting | Neon PostgreSQL |

## Demo Accounts and Access

Fans can create an account using the signup page.

The application also supports an ADMIN role. The admin account is provisioned through the backend seed configuration using `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `ADMIN_NAME`. Admin-only actions, including manual match simulation, are protected by backend authorization.

## Local Setup

### Requirements

- Node.js 20 or newer
- npm
- PostgreSQL database

### 1. Clone the repository

```bash
git clone https://github.com/Ektaawadhwaa/Cricket.git
cd Cricket
```

### 2. Configure environment variables

Create local environment files from the supplied examples:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

On Windows PowerShell, use:

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Configure the backend database connection, JWT secret, CORS origin and AI provider key as needed. Configure the frontend API and WebSocket URLs.

### 3. Install and start the backend

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npm run seed
npm run dev
```

The seed command provisions the admin account from the configured admin environment variables.

### 4. Install and start the frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite, normally:

```text
http://localhost:5173
```

## Environment Variables

The example files contain the environment variable templates:

- `backend/.env.example`
- `frontend/.env.example`

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL application connection |
| `DIRECT_URL` | Direct PostgreSQL connection for Prisma migrations |
| `JWT_SECRET` | Secret used to sign authentication tokens |
| `PORT` | Backend server port |
| `CORS_ORIGIN` | Allowed frontend origin |
| `ADMIN_EMAIL` | Admin seed email |
| `ADMIN_PASSWORD` | Admin seed password |
| `ADMIN_NAME` | Admin display name |
| `GEMINI_API_KEY` | Enables Gemini-powered features |
| `AI_COMMENTARY_BATCH_SIZE` | Number of ball events grouped for commentary generation |
| `AI_COMMENTARY_BATCH_DELAY_MS` | Commentary batch wait interval |
| `AI_COMMENTARY_DAILY_CAP` | Daily AI commentary request limit |
| `VITE_API_URL` | Frontend API base URL |
| `VITE_WS_URL` | Frontend WebSocket base URL |

Never commit real `.env` files, database credentials, API keys or JWT secrets.

## Database Migrations

Apply committed migrations to an existing database:

```bash
cd backend
npx prisma migrate deploy
```

Generate the Prisma client:

```bash
npx prisma generate
```

For local schema development, use the Prisma migration workflow configured by the backend package scripts. Review migrations before applying them to a production database.

## Tests

### Backend unit tests

```bash
cd backend
npm test
```

### Backend integration tests

Integration tests must use a disposable test database, never the production database.

```bash
cd backend
npm run test:integration
```

Configure the test database connection before running integration tests.

### Frontend production build

```bash
cd frontend
npm run build
```

## HTTP API

Authenticated requests use:

```http
Authorization: Bearer <token>
```

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/health` | Public |
| POST | `/api/auth/signup` | Public |
| POST | `/api/auth/login` | Public |
| GET | `/api/matches` | Public |
| GET | `/api/matches/:id` | Public |
| GET | `/api/matches/:id/balls?since=<seq>` | Public |
| GET | `/api/matches/:id/scorecard` | Public |
| GET | `/api/matches/:id/leaderboard` | Public |
| POST | `/api/matches/:id/predictions` | Signed-in user |
| POST | `/api/matches/:id/chat` | Signed-in user |
| POST | `/api/matches/:id/ask` | Signed-in user |
| POST | `/api/matches/:id/simulate` | Admin only |

### Request examples

Signup:

```json
{
  "email": "fan@example.com",
  "password": "example-password",
  "name": "Demo Fan"
}
```

Login:

```json
{
  "email": "fan@example.com",
  "password": "example-password"
}
```

Prediction:

```json
{
  "innings": 1,
  "over": 2,
  "bucket": "6-10"
}
```

Chat:

```json
{
  "text": "What a great over!"
}
```

Ask the Match:

```json
{
  "question": "Who is the top scorer?"
}
```

Ask returns:

```json
{
  "answer": "..."
}
```

## WebSocket Contract

The WebSocket endpoint is:

```text
/ws?matchId=<id>&since=<seq>
```

- `matchId` identifies the match.
- `since` is the last ball sequence processed by the client.
- When `since` is supplied, the server replays persisted balls after that sequence in order before continuing with live events.
- Without `since`, the connection receives live events only.
- Ball messages contain `type: "ball"` and an increasing integer `seq`.

The frontend tracks the most recently processed sequence and uses it when reconnecting. The replay and buffering flow prevents live events from being lost between replay and live delivery.

## AI Features and Guardrails

### Commentary

Ball data is passed to the AI commentary workflow. Commentary generation is asynchronous and batched. The live ball event is not held up while waiting for the AI provider.

Template commentary is retained when AI generation fails or the configured quota is exhausted.

### Ask the Match

Gemini assists with classifying supported questions. The backend retrieves and calculates answers using stored match data rather than trusting the model to generate statistics.

Unsupported questions are refused when the available data cannot support an answer.

### Chat moderation

Gemini moderation is attempted first. When the provider is unavailable, a local basic filter is used as a fallback. This fallback is less capable of identifying subtle abuse than AI moderation.

Blocked messages return HTTP 422 and are not stored or broadcast.

### Innings summary

The application selects three innings highlights using match data. AI availability does not determine the underlying match statistics.

## Deployment

### Backend — Render

- Service root directory: `backend`
- Build command:

```bash
npm ci && npx prisma generate && npx prisma migrate deploy
```

- Start command:

```bash
npm start
```

Configure the required backend environment variables in Render.

### Frontend — Vercel

- Project root directory: `frontend`
- Configure `VITE_API_URL` and `VITE_WS_URL` with the deployed backend endpoints.
- Configure SPA route fallback so browser refreshes work on application routes.

### Database — Neon

Use Neon PostgreSQL for persistent application data. Configure `DATABASE_URL` and `DIRECT_URL` in the backend deployment environment.

## Known Limitations and Trade-offs

- The simulator, WebSocket hub, in-memory rate limits and pending commentary queue run within one Node.js process.
- A backend restart disconnects WebSocket clients. Clients must reconnect and replay missed balls.
- In-memory state is not shared across multiple backend instances.
- Redis pub/sub and multi-instance WebSocket scaling are not implemented.
- Gemini has provider quotas and may become unavailable. Template commentary and local moderation fallback provide reduced functionality in that situation.
- Ask supports a defined set of question types and refuses unsupported questions.
- Voice input depends on browser speech-recognition support.
- A local load test does not establish performance at 100,000 concurrent fans.

At larger scale, the likely first bottleneck is the single WebSocket process and its CPU, memory and network capacity. A possible next step would be multiple WebSocket instances behind a load balancer, Redis pub/sub, a single simulator leader, replay caching and shared rate limits.

## AI Usage Log

AI tools were used during development for planning, implementation assistance, debugging, code review and documentation.

| Tool | Contribution |
|---|---|
| ChatGPT | Planning, technical explanations, debugging assistance, code review and documentation support |
| Claude | Planning, coding assistance, debugging and implementation review |
| Gemini API | In-application commentary, Ask question classification and chat moderation |

AI-generated suggestions and code were reviewed and integrated as part of the development process.

## Project Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the architecture diagram, data model, ball lifecycle, WebSocket reconnect/replay flow, prediction locking, AI safeguards and scaling trade-offs.
