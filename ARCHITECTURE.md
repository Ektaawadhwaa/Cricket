# Krikbuzz Live — Architecture

## Overview

Krikbuzz Live is a React web client backed by one Node.js/Express process. That process hosts the HTTP API, WebSocket hub and always-live demo simulator. PostgreSQL is the persistent source of truth for users, matches, innings, deliveries, predictions, chat messages and AI daily usage. Gemini is called asynchronously or on request for AI-assisted features.

## System diagram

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

The API, WebSocket hub and simulator run in the same backend Node process. This keeps the deployment simple, but process-local coordination is not a multi-instance scaling strategy.

## Main components

- **React client:** login/signup, match list, live scoreboard and ball feed, innings scorecard, predictions, leaderboard, chat and Ask the Match.
- **Express API:** authentication, match/scorecard/history endpoints, prediction submission and scoring, chat moderation/rate limiting, Ask and admin-only simulation.
- **WebSocket hub:** sends match events to connected clients and supports sequence-based ball replay on reconnect.
- **Demo simulator:** continuously generates deliveries for the `demo` match and updates persisted innings state.
- **PostgreSQL / Prisma:** persistent source of truth. Ball sequence is unique per match.
- **Gemini integration:** asynchronous commentary generation and AI-assisted Ask/moderation flows. AI failure must not block the live ball path.

## Life of a delivery

1. The simulator determines the next delivery outcome, including batter runs, extras, legal-ball status and any wicket.
2. The backend persists the delivery with a monotonically increasing match sequence and updates the innings totals/state transactionally.
3. The WebSocket hub broadcasts the persisted ball event. The live feed does not wait for Gemini.
4. Commentary work is queued for asynchronous, batched AI processing. If AI commentary cannot be produced, the stored template commentary remains available.
5. When the over is complete, eligible predictions are scored. Innings completion and summary behavior should be described as implemented only if the deployed code generates and persists the summary.

## Data model

| Model | Purpose | Important constraints / fields |
|---|---|---|
| `User` | Fan and admin accounts | Unique email; role enum (`FAN`, `ADMIN`) |
| `Match` | Match metadata and global sequence | `id`; `lastSeq` tracks latest match sequence |
| `Innings` | Innings state and score | Unique `(matchId, inningsNumber)`; runs, wickets, legal balls, striker and non-striker |
| `Ball` | One delivery | Unique `(matchId, seq)`; innings, over/delivery number, batter, bowler, runs, extras, wicket and commentary fields |
| `Prediction` | Fan prediction and points | Unique `(userId, matchId, innings, over)`; bucket, points and scored flag |
| `ChatMessage` | Persisted match chat | References match and user; stores display name, text and timestamp |
| `AiDailyUsage` | AI usage counter | Date-keyed count used for daily quota control |

Overs are derived from legal-ball counts. Wides and no-balls can add runs without incrementing the legal-ball count. The `Ball` sequence is unique per match, so it can continue across innings rather than restarting at each innings boundary.

## Reconnect and replay

1. The client remembers the last ball `seq` it has processed.
2. On reconnect, it opens `/ws?matchId=<id>&since=<lastSeq>`.
3. The hub registers the client and buffers new live events while it reads persisted balls with sequence numbers greater than `since`.
4. Replay events are sent in ascending sequence order, followed by buffered live events. Already-sent sequence numbers are skipped to avoid duplicates.
5. The client advances its cursor as it processes ball events and uses the new cursor on the next reconnect.

Without `since`, the connection is live-only. The HTTP history endpoint `GET /api/matches/:id/balls?since=<seq>` also returns persisted balls after the supplied sequence.

## Predictions

A fan submits `{ innings, over, bucket }`, where the bucket is `0-5`, `6-10` or `11+`. The backend determines whether that over is still open; the UI is not trusted to enforce the lock. A unique database constraint prevents duplicate predictions for the same user, match, innings and over. When the over completes, the backend scores the prediction (10 points for the exact bucket, 3 for an adjacent bucket, otherwise 0) and avoids scoring an already-scored row again.

## Keeping AI grounded and non-blocking

- **Commentary:** the live ball is persisted and broadcast before AI commentary is requested. Commentary prompts are based on delivery data. AI output is supplemental and may be delayed or unavailable due to provider quotas. Template commentary is the fallback.
- **Ask the Match:** AI is used to classify/route supported questions; the backend computes factual answers from stored match data. Unsupported questions are refused rather than answered with invented statistics. Keyword fallback behavior is used when AI classification is unavailable, where implemented.
- **Chat moderation:** Gemini moderation is attempted; when unavailable, a local basic abuse filter is used. This fallback is less capable and can miss subtle abuse. Rejected messages return HTTP 422 and should not be persisted or broadcast.
- **Usage limits:** commentary batching and daily usage controls reduce provider calls. Provider limits can still delay or disable AI-generated output.

## Trade-offs and limits

| Choice | Benefit | Cost / limitation |
|---|---|---|
| One backend process | Simple deployment and event ordering | No horizontal scaling; process-local queues and rate limits are not shared |
| PostgreSQL as source of truth | Durable balls and replay after reconnect | Replay queries add database load as fan count grows |
| In-memory WebSocket connections | Simple fan-out for one instance | Restart disconnects clients; multiple instances need a shared event bus |
| Batched AI commentary | Fewer provider requests and no blocking of live balls | Commentary can arrive later or remain template text |
| Fixed supported Ask intents | Answers can be computed from stored data | Unsupported questions must be refused |
| Local moderation fallback | Chat can still apply a basic check when Gemini is unavailable | Weaker coverage than AI moderation |

## What changes at 100,000 fans

The current single WebSocket process is the likely first bottleneck: CPU, memory, outbound bandwidth and reconnect bursts. Reconnect replay can also increase database read load. The next design would use multiple stateless WebSocket instances behind a load balancer, Redis pub/sub (or an equivalent broker) for cross-instance fan-out, one elected simulator leader, cached recent-ball replay, shared rate limits and randomized reconnect backoff. This is a proposed scaling plan, not a claim that the current implementation has been load-tested at that scale.
