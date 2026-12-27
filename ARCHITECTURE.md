# Krikbuzz Live â€” Architecture
## Overview
Krikbuzz Live is a React web client backed by one Node.js/Express process. That process hosts the HTTP API, WebSocket hub and always-live demo simulator. PostgreSQL is the persistent source of truth for users, matches, innings, deliveries, predictions, chat messages and AI daily usage. Gemini provides AI-assisted commentary, question classification and chat moderation.
The application has been tested across its main user flows, including authentication, role enforcement, live match updates, predictions, chat and AI-assisted features.
## System Diagram
```mermaid
flowchart LR
    UI[React app on Vercel] -->|REST / HTTPS| API[Express API on Render]
    UI <-->|WebSocket| HUB[WebSocket hub]
    SIM[Demo ball simulator] -->|Persist delivery and innings state| DB[(Neon PostgreSQL)]
    SIM -->|Broadcast ball event| HUB
    API -->|Read and write application data| DB
    HUB -->|Replay persisted balls after since| DB
    SIM -.->|Asynchronous batched commentary| AI[Gemini API]
    API -.->|Ask classification and chat moderation| AI
```
The API, WebSocket hub and simulator run in the same backend Node.js process. This keeps deployment simple, but process-local coordination is not a multi-instance scaling strategy.
## Main Components
- **React client:** Login/signup, match list, live scoreboard and ball feed, innings scorecard, predictions, leaderboard, chat and Ask the Match.
- **Express API:** Authentication, match/scorecard/history endpoints, prediction submission and scoring, chat moderation/rate limiting, Ask and admin-only simulation.
- **WebSocket hub:** Sends match events to connected clients and supports sequence-based ball replay on reconnect.
- **Demo simulator:** Continuously generates deliveries for the `demo` match and updates persisted innings state.
- **PostgreSQL / Prisma:** Persistent source of truth. Ball sequence is unique per match.
- **Gemini integration:** Asynchronous commentary generation and AI-assisted Ask/moderation flows. AI failure does not block the live ball path.
## Life of a Delivery
1. The simulator determines the next delivery outcome, including batter runs, extras, legal-ball status and any wicket.
2. The backend persists the delivery with a monotonically increasing match sequence and updates innings totals and state transactionally.
3. The WebSocket hub broadcasts the persisted ball event. The live feed does not wait for Gemini.
4. Commentary work is queued for asynchronous, batched AI processing. If AI commentary cannot be produced, stored template commentary remains available.
5. When an over is complete, eligible predictions are scored.
6. When an innings ends, the backend selects three highlights and generates an innings summary. Gemini is used when available; otherwise, a plain-text fallback summary is generated. The summary is persisted with the innings.
## Data Model
| Model | Purpose | Important constraints / fields |
|---|---|---|
| `User` | Fan and admin accounts | Unique email; role enum (`FAN`, `ADMIN`) |
| `Match` | Match metadata and global sequence | `id`; `lastSeq` tracks latest match sequence |
| `Innings` | Innings state and score | Unique `(matchId, inningsNumber)`; runs, wickets, legal balls, striker, non-striker and summary |
| `Ball` | One delivery | Unique `(matchId, seq)`; innings, over/delivery number, batter, bowler, runs, extras, wicket and commentary fields |
| `Prediction` | Fan prediction and points | Unique `(userId, matchId, innings, over)`; bucket, points and scored flag |
| `ChatMessage` | Persisted match chat | References match and user; stores display name, text and timestamp |
| `AiDailyUsage` | AI usage counter | Date-keyed count used for daily quota control |
Overs are derived from legal-ball counts. Wides and no-balls can add runs without incrementing the legal-ball count. The `Ball` sequence is unique per match, so it continues across innings rather than restarting at each innings boundary.
## Reconnect and Replay
1. The client remembers the last ball `seq` it has processed.
2. On reconnect, it opens `/ws?matchId=<id>&since=<lastSeq>`.
3. The hub registers the client and buffers new live events while it reads persisted balls with sequence numbers greater than `since`.
4. Replay events are sent in ascending sequence order, followed by buffered live events. Already-sent sequence numbers are skipped to avoid duplicates.
5. The client advances its cursor as it processes ball events and uses the new cursor on the next reconnect.
Without `since`, the connection is live-only. The HTTP history endpoint `GET /api/matches/:id/balls?since=<seq>` also returns persisted balls after the supplied sequence.
## Predictions
A fan submits `{ innings, over, bucket }`, where the bucket is `0-5`, `6-10` or `11+`.
The backend determines whether that over is still open; the UI is not trusted to enforce the lock. A unique database constraint prevents duplicate predictions for the same user, match, innings and over.
When the over completes, the backend scores predictions:
- 10 points for the exact bucket.
- 3 points for an adjacent bucket.
- 0 points otherwise.
Scoring avoids updating a prediction that has already been scored.
## Keeping AI Grounded and Non-blocking
- **Commentary:** The live ball is persisted and broadcast before AI commentary is requested. Commentary prompts are based on delivery data. AI output is supplemental and may be delayed or unavailable due to provider quotas. Template commentary is the fallback.
- **Ask the Match:** Gemini classifies supported questions, while the backend computes factual answers from stored match data. A keyword-based fallback classifier handles supported questions when AI classification is unavailable. Unsupported questions are refused rather than answered with invented statistics.
- **Chat moderation:** Gemini moderation is attempted first. When unavailable, a local basic abuse filter is used. This fallback is less capable and can miss subtle abuse. Rejected messages return HTTP 422 and are not persisted or broadcast.
- **Innings summary:** Code selects the highlights from stored match data. Gemini generates the narrative when available; otherwise, a plain-text fallback is used.
- **Usage limits:** Commentary batching and daily usage controls reduce provider calls. Provider limits can still delay or disable AI-generated output.
## Trade-offs and Limits
| Choice | Benefit | Cost / limitation |
|---|---|---|
| One backend process | Simple deployment and event ordering | No horizontal scaling; process-local queues and rate limits are not shared |
| PostgreSQL as source of truth | Durable balls and replay after reconnect | Replay queries add database load as fan count grows |
| In-memory WebSocket connections | Simple fan-out for one instance | Restart disconnects clients; multiple instances need a shared event bus |
| Batched AI commentary | Fewer provider requests and no blocking of live balls | Commentary can arrive later or remain template text |
| Fixed supported Ask intents | Answers can be computed from stored data | Unsupported questions must be refused |
| Local moderation fallback | Chat can still apply a basic check when Gemini is unavailable | Weaker coverage than AI moderation |
## What Changes at 100,000 Fans?
The current single WebSocket process is the likely first bottleneck: CPU, memory, outbound bandwidth and reconnect bursts. Reconnect replay can also increase database read load.
The next design would use:
- Multiple stateless WebSocket instances behind a load balancer.
- Redis pub/sub or an equivalent broker for cross-instance fan-out.
- One elected simulator leader to prevent duplicate simulation.
- Cached recent-ball replay.
- Shared rate limits.
- Randomized reconnect backoff.
