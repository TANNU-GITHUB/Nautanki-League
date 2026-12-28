<div align="center">

<img src="./public/assets/nautanki-logo.png" alt="Nautanki League Logo" width="140" />

# Nautanki League

**Real-time multiplayer 3D acting & guessing game built with React Three Fiber, MediaPipe, WebRTC, Socket.IO, and AI-powered judging.**

[![Live Frontend](https://img.shields.io/badge/Frontend-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://nautanki-league.vercel.app)
[![Live Backend](https://img.shields.io/badge/Backend-Render-46E3B7?style=for-the-badge&logo=render&logoColor=black)](https://nautanki-league.onrender.com/health)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-R3F-000000?style=for-the-badge&logo=threedotjs&logoColor=white)](https://r3f.docs.pmnd.rs/)

**[Play Live](https://nautanki-league.vercel.app)** · **[API Health Check](https://nautanki-league.onrender.com/health)** · **[Deployment Guide](#deployment)** · **[Local Setup](#local-development)**

</div>

---

## Live Links

| Service | Host | URL | Status / Notes |
| --- | --- | --- | --- |
| **Frontend** | Vercel | [nautanki-league.vercel.app](https://nautanki-league.vercel.app) | React + Vite production build |
| **Backend API & Socket.IO** | Render | [nautanki-league.onrender.com](https://nautanki-league.onrender.com) | Auto-deploys from `main` |
| **Health Endpoint** | Render | [nautanki-league.onrender.com/health](https://nautanki-league.onrender.com/health) | Returns API & MongoDB status |

> **Cold-start note:** The backend runs on Render's free tier and sleeps after periods of inactivity. The first request after idle may take 30–60 seconds to wake up.

---

## Overview

**Nautanki League** brings classic party charades into a shared 3D living room. Players create or join a private 6-character room (2–4 players, real participants or playable AI bots), pick one of eight animated 3D characters, and take turns acting out secret prompts while everyone else races to guess correctly.

- **Real players** perform live via **WebRTC** video/audio mesh with optional **MediaPipe** pose & hand tracking retargeted onto their 3D avatar.
- **AI bot players** generate dynamic, non-deterministic 3D acting scripts (via **Groq / Grok**) and play them out directly on the 3D stage.
- **Guesses** are evaluated semantically via **Gemini** (with a local text-similarity fallback) and scored **Skribbl-style** with guess privacy protection.

---

## Key Features

- **2–4 Player Private Rooms** — Join with a 6-character room code, enforce room capacity atomically, and mix real players with playable demo bots.
- **Interactive 3D Living Room** — Built with React Three Fiber and Drei, featuring FBX couches, central round table, rug, houseplant, and orbit/zoom camera controls.
- **8 Selectable 3D Characters** — Preview all four male and four female rigged FBX characters in a unified 3D gallery before the match.
- **Live Pose Tracking & Bot Acting** — MediaPipe pose/hand landmark extraction with One Euro smoothing (`src/pose/`) plus scripted 3D bot performances (`botActingScript.ts` + `botActor.ts`).
- **Live Camera & Audio (No Recording)** — Peer-to-peer WebRTC mesh in a dedicated sidebar beside the 3D stage. Nothing is recorded or uploaded to the server.
- **Per-Turn Categories** — Choose between **Mix**, **Bollywood Movies**, **Songs**, **Actor**, and **Word**.
- **AI Semantic Judging & Guess Privacy** — Gemini evaluates paraphrases and partial matches (local fallback when unconfigured), while 50%+ close-guess privacy keeps answers hidden from other guessers.
- **Skribbl-Style Scoring & Rotation** — Speed-based points across configurable rounds, turn reveals, and final standings with instant replay or lobby reset.
- **Light / Dark Theme Toggle** — Persistent theme switching (`useTheme.ts` + `ThemeToggle.tsx`) and custom brand logo/favicon.

---

## Architecture

```mermaid
flowchart LR
  U[Browser Clients] -->|HTTPS| V["Frontend (Vercel)<br/>React 19 · Vite · R3F"]
  V -->|REST API + Bearer Token| R["Backend (Render)<br/>Express 5 · Socket.IO"]
  V <-->|WebSocket Signaling| R
  U <-->|WebRTC P2P Mesh| U
  R -->|Mongoose| M[(MongoDB Atlas)]
  R -->|Semantic Judging| G[Gemini API]
  R -->|Bot Acting Scripts| X[Groq / Grok API]
```

- **Frontend (`/`):** React 19 SPA compiled by Vite, hosting the 3D stage, MediaPipe WASM/task assets, WebRTC client, and Socket.IO client.
- **Backend (`NautankiLeague_Backend_Starter/server/`):** Express 5 + TypeScript API, Socket.IO room/signaling server, hashed guest-session auth, MongoDB models (`GameRoom`, `GuestSession`), and AI integrations.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, React Three Fiber, Drei, Three.js, Socket.IO Client |
| **Computer Vision** | MediaPipe Tasks Vision (Pose & Hand Landmarker), One Euro Filter |
| **Real-Time Media** | WebRTC (STUN + optional TURN relay), Socket.IO signaling |
| **Backend** | Node.js >= 20, Express 5, TypeScript, Socket.IO 4, Helmet, CORS |
| **Database** | MongoDB / MongoDB Atlas, Mongoose 8 |
| **AI Services** | Groq / Grok (xAI) for dynamic bot acting scripts, Gemini for semantic guess judging |
| **Hosting** | Vercel (Frontend), Render (Backend) |

---

## Deployment

### Backend — Render

| Setting | Value |
| --- | --- |
| **Repository** | `TANNU-GITHUB/Nautanki-League` (`main`) |
| **Root Directory** | `NautankiLeague_Backend_Starter/server` |
| **Build Command** | `npm install --include=dev && npm run build` |
| **Start Command** | `npm start` |
| **Auto-Deploy** | Enabled on push to `main` |

Required & optional environment variables on Render:

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | Yes | `production` |
| `MONGODB_URI` | Yes | MongoDB Atlas URI (append `/nautankileague?retryWrites=true&w=majority` to avoid the default `test` DB) |
| `CLIENT_ORIGIN` | Yes | Exact frontend origin: `https://nautanki-league.vercel.app` (**no trailing slash**) |
| `GROK_API_KEY` | Optional | Enables AI 3D bot acting scripts (also accepts `GROQ_API_KEY` or `XAI_API_KEY`) |
| `GROK_BASE_URL` | Optional | Defaults to `https://api.groq.com/openai/v1` for `gsk_` keys, else `https://api.x.ai/v1` |
| `GROK_MODEL` | Optional | Defaults to `openai/gpt-oss-120b` (Groq) or `grok-3-mini` (xAI) |
| `GEMINI_API_KEY` | Optional | Enables Gemini semantic guess matching (local fallback if unset) |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.8-flash` |

> Leave `PORT` unset on Render — the platform injects it automatically. Ensure MongoDB Atlas **Network Access** permits connections from Render.

### Frontend — Vercel

| Setting | Value |
| --- | --- |
| **Project** | `nautanki-league` (`tusharparihar05s-projects`) |
| **Framework Preset** | Vite |
| **Root Directory** | `./` |
| **Build Command** | `vite build` |
| **Output Directory** | `dist` |
| **Production URL** | `https://nautanki-league.vercel.app` |

Production environment variables on Vercel:

| Variable | Required | Value / Description |
| --- | --- | --- |
| `VITE_API_URL` | Yes | `https://nautanki-league.onrender.com` |
| `VITE_SOCKET_URL` | Yes | `https://nautanki-league.onrender.com` |
| `VITE_STUN_URL` | Optional | Custom STUN server (defaults to Google STUN) |
| `VITE_TURN_URL` | Optional | TURN server URL for restrictive mobile/campus networks |
| `VITE_TURN_USERNAME` | Optional | TURN username |
| `VITE_TURN_CREDENTIAL` | Optional | TURN credential |

### Redeploying Updates

- **Backend (Render):** Updates automatically when commits are pushed to `main` on `TANNU-GITHUB/Nautanki-League`.
- **Frontend (Vercel):** Deployed via Vercel CLI from the local checkout (`TANNU-GITHUB/Nautanki-League` is not directly linked to Vercel's GitHub App on the personal account). After pulling the latest changes, deploy with:

```bash
git pull origin main
npx vercel --prod
```

> To enable automatic frontend deploys on every push, import `TANNU-GITHUB/Nautanki-League` directly from the repository owner's Vercel account (or approve the Vercel GitHub App) and configure the two `VITE_*` variables above.

---

## Local Development

### Prerequisites

- **Node.js 20+** and npm
- **MongoDB** (local instance or MongoDB Atlas)
- Camera & microphone permissions for live performing (`localhost` is supported; HTTPS is required in production)

### 1. Start the Backend

```bash
cd NautankiLeague_Backend_Starter/server
npm install
cp .env.example .env
```

Update `NautankiLeague_Backend_Starter/server/.env`:

```env
PORT=5001
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/nautankileague
CLIENT_ORIGIN=http://localhost:5173
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.8-flash
GROK_API_KEY=your_groq_or_xai_api_key
GROK_BASE_URL=https://api.groq.com/openai/v1
GROK_MODEL=openai/gpt-oss-120b
```

```bash
npm run dev
```

### 2. Start the Frontend

Open a second terminal at the repository root:

```bash
npm install
cp .env.example .env
```

Make sure `VITE_API_URL` and `VITE_SOCKET_URL` match your backend `PORT` (e.g., `http://localhost:5001`):

```env
VITE_API_URL=http://localhost:5001
VITE_SOCKET_URL=http://localhost:5001
```

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

---

## How a Match Works

1. The host creates a private room and shares its 6-character code.
2. 2–4 players (real or AI bots) join, choose from the eight 3D FBX characters in the gallery, and ready up.
3. The host starts the match; the performer chooses a category (if prompted) and receives the secret acting prompt privately.
4. Real players act on camera (with optional pose tracking); bots play generated 3D acting scripts on stage.
5. Guessers submit guesses and chat messages in the side panel while watching the live stage and video feed.
6. The backend scores guesses using Gemini (or local similarity fallback), reveals the turn result, and rotates to the next performer.
7. After all rounds finish, final standings are shown with options to replay or return to the lobby.

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Service and MongoDB connection health check |
| `POST` | `/api/guest-session` | Create a guest session and bearer token |
| `GET` / `PATCH` | `/api/guest-session` | Retrieve or update current guest session |
| `POST` | `/api/rooms` | Create a game room |
| `POST` | `/api/rooms/:code/join` | Join a room (atomic 4-player max check) |
| `GET` | `/api/rooms/:code` | Fetch public room snapshot |
| `PATCH` | `/api/rooms/:code/ready` | Toggle player ready status |
| `PATCH` | `/api/rooms/:code/settings` | Update room settings (round count, etc.) |
| `PATCH` | `/api/rooms/:code/players/me/character` | Save selected 3D character |
| `POST` | `/api/rooms/:code/demo-players` | Add playable AI bot players |
| `DELETE` | `/api/rooms/:code/players/:playerId` | Remove a player from the room |
| `POST` | `/api/rooms/:code/start` | Start the match |
| `POST` | `/api/rooms/:code/choose-category` | Pick the category for the current turn |
| `POST` | `/api/rooms/:code/live-message` | Submit a guess or chat comment |
| `POST` | `/api/rooms/:code/finish-turn` | Judge guesses and reveal turn results |
| `POST` | `/api/rooms/:code/advance-turn` | Move to the next performer |
| `POST` | `/api/rooms/:code/replay` | Replay a match in the same room |
| `POST` | `/api/rooms/:code/reset` | Reset room back to the lobby |
| `DELETE` | `/api/rooms/:code/leave` | Leave or close the room |

Socket.IO broadcasts room snapshots and relays WebRTC offer/answer/ICE signaling strictly within room boundaries. Secret prompts are emitted only to the active performer's private channel.

---

## Project Structure

```text
Nautanki-League/
├── public/
│   ├── assets/                        # Brand logo and stage imagery
│   ├── mediapipe/                     # Bundled WASM runtime & pose/hand models
│   └── models/                        # Living-room & 8 selectable character FBX assets
├── src/
│   ├── components/
│   │   ├── characters/                # 3D character loaders, previews, and gallery
│   │   ├── game/                      # R3F living-room scene, seats, furniture, avatars
│   │   ├── layout/                    # BrandLogo, RoomHeader
│   │   └── ui/                        # BackendStatus, ThemeToggle, Modal, Toast, Icon
│   ├── constants/                     # Room limits & category definitions
│   ├── hooks/                         # useWebRTC, usePoseTracker, useTheme, useBackendConnection
│   ├── pages/                         # LandingPage, LobbyPage, LiveGamePage, LiveResultsPage
│   ├── pose/                          # MediaPipe extractor, retargeter, One Euro filter, botActor
│   ├── services/                      # Typed API client (gameApi.ts)
│   └── types/                         # Shared game & pose TypeScript definitions
└── NautankiLeague_Backend_Starter/
    └── server/
        └── src/
            ├── config/                # env.ts, database.ts
            ├── controllers/           # health.controller.ts
            ├── middleware/            # Guest auth, error & 404 handlers
            ├── models/                # GameRoom.ts, GuestSession.ts
            ├── routes/                # game.routes.ts, health.routes.ts
            ├── sockets/               # Socket.IO room & WebRTC signaling
            └── utils/                 # botActingScript, botRunner, grok, liveGame, prompts
```

---

## Verification

```bash
# Frontend checks
npm run build
npm run lint
npm run typecheck

# Backend checks
cd NautankiLeague_Backend_Starter/server
npm run typecheck
npm run build
```

---

## Security Notes

- Guest session tokens are stored **hashed** in MongoDB; clients authenticate via bearer token.
- Secret prompts are isolated from public room snapshots and never sent to guessers.
- API keys (`GEMINI_API_KEY`, `GROK_API_KEY`) and database credentials remain strictly **server-side**.
- Never commit `.env` files, API keys, MongoDB credentials, or production TURN credentials.
- Serve production builds over **HTTPS** to enable camera/microphone permissions and secure WebRTC.
- Keep `CLIENT_ORIGIN` on Render matched to the exact deployed frontend URL with no trailing slash.

---

## License

See [LICENSE](./LICENSE) for details.
