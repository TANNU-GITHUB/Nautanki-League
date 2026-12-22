# Nautanki League — Live Guessing Edition

Nautanki League is a real-time multiplayer acting and guessing game. Players join a private room, one player acts out a secret prompt on camera, and everyone else watches the live feed while sending guesses and chat comments. At the end of the turn, the judge scores guesses by semantic closeness and awards points to the closest answer.

## What's in this version

- **2–4 real players per room.** A match can only start once at least two real players are connected and ready. Demo bots are not used in live matches.
- **Immersive living-room stage.** A 3D room places four supplied FBX couches around a central round table, with a plant on the table and a round rug underneath. Each selected player character is seated on a couch with their display name above them. The camera can orbit and zoom around the set.
- **Eight supplied 3D characters.** Every player can preview and choose from four men and four women FBX characters in the lobby before the match starts. The selected model appears seated in the live room.
- **Separate live-camera panel.** WebRTC video tiles appear in a dedicated sidebar beside the 3D room. They never cover the room scene. Camera and microphone controls remain below the stage.
- **Separate room chat.** Guesses and comments stay in their own panel below the live-camera tiles, leaving the central 3D room unobstructed.
- **Private acting prompt.** The secret prompt is sent only to the current performer. Other players see the public game state, not the answer.
- **Live guess and chat panel.** Players can submit up to five guesses per turn and send short comments while watching. The performer cannot guess their own prompt.
- **AI-based answer judging.** When `GEMINI_API_KEY` is configured, Gemini evaluates semantic similarity and paraphrases. Without a key, a local text-similarity fallback keeps the game playable.
- **Rotating performers and points.** Each participant gets a turn in each round. The closest guess earns points; turn outcomes and the final standings are shown after the match.
- **No recording or clip upload.** The app streams the live camera feed through WebRTC. It does not use `MediaRecorder`, save recordings, or upload player videos.
- Existing room codes, lobby styling, game flow, and round-count choices are retained.

## Requirements

- Node.js 20 or later and npm
- MongoDB locally or a reachable MongoDB Atlas database
- Camera/microphone permissions for players who want to perform or speak
- HTTPS in deployed environments (camera/mic browser permissions generally require a secure context; localhost is suitable for local development)

## Run locally

Use two terminals from the project root.

### 1. Start the backend

```bash
cd NautankiLeague_Backend_Starter/server
npm install
cp .env.example .env
```

Edit `NautankiLeague_Backend_Starter/server/.env`:

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/nautankileague
CLIENT_ORIGIN=http://localhost:5173
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.8-flash
```

`GEMINI_API_KEY` is optional. Add your own key to enable Gemini semantic judging. Keep this file private and never commit it.

Start the API:

```bash
npm run dev
```

The backend listens at `http://localhost:5000` and needs MongoDB to be reachable.

### 2. Start the frontend

Open a second terminal at the project root:

```bash
npm install
cp .env.example .env
npm run dev
```

The root frontend manifest now includes React Three Fiber, Drei, and Three.js. Run `npm install` once on your machine so npm refreshes the frontend lockfile with these new packages. Open `http://localhost:5173` after Vite starts.

The frontend `.env` defaults to:

```env
VITE_API_URL=http://localhost:5000
VITE_SOCKET_URL=http://localhost:5000
```

Keep the frontend origins aligned with the backend `CLIENT_ORIGIN` if you change ports or deploy the app.

## 3D room scene

The live room is rendered with **React Three Fiber** (`@react-three/fiber`) and **Drei**. The four couches, rug, round table, plant, and eight selectable character models load from the supplied FBX assets in `public/models/`. The lobby's `CharacterPreview3D.tsx` displays the currently selected FBX character. The scene is split into reusable files under `src/components/game/room/`: `FurnitureAsset.tsx` loads and scales FBX props, `SeatedCharacter.tsx` positions each player's model on a couch and renders the nameplate, `RoomEnvironment.tsx` defines the room shell and lighting, and `sceneAssets.ts` stores model paths and the four fixed seat positions. `GameRoomScene.tsx` composes these components inside the React Three Fiber canvas. Orbit controls let players rotate and zoom the room camera.

Character animation clips embedded in an FBX are exposed through Drei's `useAnimations` hook. To trigger an existing clip from a parent component, pass a `playerAnimations` map keyed by player ID, for example `playerAnimations={{ [performerId]: 'wave' }}`. The value must match a clip name present in that character's FBX; the component falls back to an available idle clip when possible. The supplied FBX characters may not contain animation clips yet, so import or add animation clips to the FBX before expecting visible wave/dance/acting motion. This keeps the character animation system ready for future animated assets without pretending the current static models already animate.

If WebGL or an FBX asset cannot load, the scene displays a CSS room preview so the live match UI remains available.

Nautanki League supports **2–4 players per room**. The frontend and backend both enforce the maximum, including an atomic backend check to prevent simultaneous join requests from creating a fifth seat. The live stage assigns one 3D couch seat to each player. Live camera feeds are rendered in the separate sidebar, not on top of the 3D scene.

## Live video networking

The app uses a small-room WebRTC mesh: each browser sends its camera/microphone stream directly to the other players in the room. This is suitable for the requested 2–4 player size and avoids storing video on the backend. STUN is configured for basic connection establishment.

Some corporate, campus, or restrictive mobile networks block direct peer connections. For more reliable production connectivity, configure a TURN service in the frontend environment:

```env
VITE_TURN_URL=turn:your-turn-host:3478
VITE_TURN_USERNAME=your_turn_username
VITE_TURN_CREDENTIAL=your_turn_credential
```

Use credentials supplied by your TURN provider. Do not commit production TURN credentials. For a deployed site, serve the frontend over HTTPS.

## How a match works

1. The host creates a room and shares its six-character code.
2. Between two and four real players join, preview one of the eight 3D FBX characters, choose their character, and ready up.
3. The host starts the match. The server assigns the first performer and privately sends that person the acting prompt.
4. All players see the 3D living room with contestants seated around the central table. Live cameras and the chat are displayed in separate sidebar panels. Non-performers can send up to five guesses per turn.
5. After the 45-second turn (or when the performer ends early), the backend judges guesses. Gemini is used when configured; otherwise the local fallback scores textual overlap.
6. The highest-scoring guess earns points. After a short reveal, the next player performs. This rotates until each player has acted once per round.
7. The final results page shows the standings and turn history. The host can replay or return to the lobby.

## Main live-game API routes

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/guest-session` | Create a guest session |
| POST | `/api/rooms` | Create a room |
| POST | `/api/rooms/:code/join` | Join a room (maximum four players) |
| GET | `/api/rooms/:code` | Load a room snapshot |
| PATCH | `/api/rooms/:code/ready` | Update ready status |
| PATCH | `/api/rooms/:code/settings` | Update round count |
| PATCH | `/api/rooms/:code/players/me/character` | Save the selected character |
| POST | `/api/rooms/:code/start` | Start a live match (minimum two ready real players) |
| POST | `/api/rooms/:code/live-message` | Send a guess or chat comment |
| POST | `/api/rooms/:code/finish-turn` | Judge guesses and reveal the result |
| POST | `/api/rooms/:code/advance-turn` | Advance to the next performer |
| POST | `/api/rooms/:code/replay` | Start another match in the same room |
| POST | `/api/rooms/:code/reset` | Reset the room to its lobby |
| DELETE | `/api/rooms/:code/leave` | Leave or close the room |

Socket.IO broadcasts room changes and relays WebRTC offer/answer/ICE messages only between members of the same room. The private prompt is sent only to the active performer's player channel.

## Security and deployment notes

- MongoDB guest tokens are stored as hashes; the browser holds the bearer token and sends it with API requests.
- The secret acting prompt is stored separately from the public room snapshot and is not broadcast to guessers.
- Do not commit `.env`, API keys, MongoDB credentials, or TURN credentials.
- Use HTTPS in production and configure CORS (`CLIENT_ORIGIN`) for the deployed frontend.
- The Gemini API key is used server-side only; it is never sent to browsers.

## Verify

```bash
# Frontend
npm run build
npm run lint

# Backend
cd NautankiLeague_Backend_Starter/server
npm run typecheck
npm run build
```

Health check:

```bash
curl http://localhost:5000/health
```

A healthy response includes `"status":"ok"` and `"database":"connected"`.

## Project structure

- `src/` — React frontend, live match pages, WebRTC hook, UI, and API client.
- `src/components/game/GameRoomScene.tsx` — React Three Fiber canvas and room-scene composition.
- `src/components/game/room/` — reusable furniture, room environment, seated character/animation controller, and shared scene asset/seat configuration.
- `public/models/living-room/` — supplied FBX assets for the round rug, couch, round table, and houseplant.
- `public/models/characters/men/` and `public/models/characters/women/` — the eight selectable FBX character models.
- `NautankiLeague_Backend_Starter/server/src/` — Express API, MongoDB models, guest-session auth, Gemini judging, and Socket.IO/WebRTC signaling.



## 3D character and living-room update

- Character selection displays all eight supplied FBX characters together in one animated 3D gallery. Select a character by clicking its model card; the previous single-character side preview and CSS robot stand-ins have been removed.
- The eight FBX character files include animation clips. The gallery and lobby previews loop their idle clips, while the lobby emotes select bundled wave/interaction/movement clips where available.
- The live room seats each contestant on one of the four supplied-FBX couches around the central round table. The seated pose bends the leg and knee bones while the bundled idle animation continues on the upper body.
- Visible 3D sofa cushions and a round table support are included beneath the supplied FBX furniture models so the seating layout and tabletop remain visible if a detail FBX asset cannot be loaded.
- Live streams and chat remain in their separate side column, outside the 3D room viewport.

## Latest 3D scene fixes

The live room has a raised, pulled-back camera, guaranteed visible sofa/table geometry beneath the supplied FBX furniture, four inward-facing couch seats, and seated character poses using the source FBX idle clips. The character picker displays the eight supplied FBX models in a two-row 3D gallery rather than robot stand-ins. The room canvas is revealed when the loaded scene mounts.
