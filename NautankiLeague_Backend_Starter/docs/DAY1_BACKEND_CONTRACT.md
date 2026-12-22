# Nautanki League — Frontend/Backend Contract

The frontend uses the Express REST API for room state and Socket.IO for room updates. MongoDB is the source of truth for guest sessions, room membership, player state, match state, submissions, votes, and results.

## Local origins

| Item | Value |
|---|---|
| Frontend | `http://localhost:5173` |
| Backend | `http://localhost:5000` |
| Health | `GET /health` |
| Socket.IO | `http://localhost:5000` |

## Authentication

`POST /api/guest-session` accepts `{ "displayName": "Guest" }` and returns `{ guestId, guestToken, displayName }`. The browser sends the token as `X-Guest-Token`; Socket.IO sends it as `auth.token`. The backend stores a hash of the token and associates guest IDs with room player IDs in a separate membership map.

## Room states

`lobby -> playing -> voting -> results -> finished`

The server validates room membership and host actions. The active player is derived from the room snapshot; the API does not trust a client-provided player ID for authenticated actions.

## Implemented REST endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/guest-session` | Create guest identity |
| GET / PATCH | `/api/guest-session` | Read/update guest identity |
| POST | `/api/rooms` | Create room |
| POST | `/api/rooms/:code/join` | Join room |
| GET | `/api/rooms/:code` | Fetch snapshot and current player ID |
| PATCH | `/api/rooms/:code/ready` | Ready status |
| PATCH | `/api/rooms/:code/settings` | Round count |
| POST | `/api/rooms/:code/demo-players` | Fill with simulated players |
| PATCH | `/api/rooms/:code/demo-players/:playerId/connection` | Toggle demo connection |
| PATCH | `/api/rooms/:code/players/me/character` | Choose character |
| DELETE | `/api/rooms/:code/players/:playerId` | Remove a simulated player |
| POST | `/api/rooms/:code/start` | Start match |
| POST | `/api/rooms/:code/submissions` | Submit score metadata |
| DELETE | `/api/rooms/:code/submissions/me` | Retry own submission |
| POST | `/api/rooms/:code/submissions/me/share` | Share and advance |
| POST | `/api/rooms/:code/votes` | Cast vote |
| POST | `/api/rooms/:code/reveal-results` | Reveal results |
| POST | `/api/rooms/:code/next-round` | Advance round |
| POST | `/api/rooms/:code/end` | End match |
| POST | `/api/rooms/:code/replay` | Replay match |
| POST | `/api/rooms/:code/reset` | Reset to lobby |
| DELETE | `/api/rooms/:code/leave` | Leave room or close as host |

## Socket.IO events

| Event | Direction | Purpose |
|---|---|---|
| `room:watch` | Client -> server | Subscribe to a room after membership validation |
| `room:updated` | Server -> room | Broadcast authoritative room snapshot |
| `room:closed` | Server -> room | Notify members that the host closed the room |
| `room:error` | Server -> client | Report subscription errors |

Every room mutation is broadcast after it is persisted.

## Media and AI boundary

Pose scores are demo values generated in the browser and checked for finite bounded values by the server. Camera videos remain local and are not uploaded. A production clip-sharing feature needs an object-storage provider, upload authorization, deletion controls, and media retention policy. AI inference is not implemented in this version.
