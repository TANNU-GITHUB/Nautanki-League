# Nautanki League Backend

The backend contains the shared room API, MongoDB persistence, guest-token authentication, and Socket.IO room updates.

## Requirements

- Node.js 20 or newer
- npm
- A reachable local MongoDB instance or MongoDB Atlas database

## Run locally

```bash
cd NautankiLeague_Backend_Starter/server
npm install
cp .env.example .env
```

Set `MONGODB_URI` in `.env`, then run:

```bash
npm run dev
```

The API listens on `http://localhost:5000` by default. The configured `CLIENT_ORIGIN` must match the Vite frontend origin (`http://localhost:5173` by default).

## Authentication

Create a guest session with `POST /api/guest-session` and a JSON body containing `displayName`. The response contains a bearer token. Store it client-side and send it as `X-Guest-Token` for REST calls; Socket.IO accepts the same value in `auth.token`.

The database stores only the token hash. Guest sessions expire after 14 days. Room membership is maintained separately from the public room snapshot.

## Available game functionality

The API supports guest session lifecycle, room creation/joining, room snapshots, ready status, character selection, round settings, simulated bot players, match start, validated performance score submission, sharing/turn advancement, voting, round results, next round, replay, reset, and leaving/closing a room.

Every room mutation emits `room:updated` to the Socket.IO room. A host closing a room emits `room:closed`.

## Score and media constraints

Scores are validated on the server:

- `poseScore` and `holdScore`: finite numbers from 0 to 100
- `confidence` and `validFrameRatio`: finite numbers from 0 to 1

Camera recording is local only. The server stores score and submission metadata, never browser blob URLs or video files. Real clip sharing requires a storage service and an upload/authorization flow.

## Verify

```bash
npm run typecheck
npm run build
curl http://localhost:5000/health
```

The server does not start when MongoDB is unavailable, so a successful health check reflects an active database connection.
