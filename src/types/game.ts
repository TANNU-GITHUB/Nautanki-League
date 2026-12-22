export type RoomStatus = 'lobby' | 'playing' | 'voting' | 'results' | 'finished';
export type TurnPhase = 'choosing' | 'acting' | 'reveal';

export type GameCategory = 'mix' | 'bollywood' | 'hollywood' | 'movies' | 'songs' | 'characters' | 'words';

export type BotActionId =
  | 'idle_ready'
  | 'wave'
  | 'reach_out'
  | 'arms_wide'
  | 'point_forward'
  | 'raise_both'
  | 'stop_hand'
  | 'salute'
  | 'muscle_flex'
  | 'boxing'
  | 'bat_swing'
  | 'guitar_strum'
  | 'dance_groove'
  | 'disco_point'
  | 'horse_ride'
  | 'balance_walk'
  | 'sneak'
  | 'crouch_hide'
  | 'matrix_dodge'
  | 'lift_heavy'
  | 'shiver'
  | 'facepalm'
  | 'think_chin'
  | 'peek_look'
  | 'phone_call'
  | 'scrub'
  | 'stir_cook'
  | 'shoot_web'
  | 'flying'
  | 'bow'
  | 'victory_jump'
  | 'dramatic_laugh'
  | 'shrug';

export type Vec3Tuple = [number, number, number];
export type BotHandShape = 'open' | 'fist' | 'point' | 'relaxed' | 'pinch';

export type BotPoseSpec = {
  hipOffset?: Vec3Tuple;
  rootYaw?: number;
  spineDir?: Vec3Tuple;
  shoulderTwist?: number;
  shoulderTilt?: number;
  headForward?: Vec3Tuple;
  upperArmL?: Vec3Tuple;
  lowerArmL?: Vec3Tuple;
  handDirL?: Vec3Tuple;
  fingerL?: BotHandShape;
  upperArmR?: Vec3Tuple;
  lowerArmR?: Vec3Tuple;
  handDirR?: Vec3Tuple;
  fingerR?: BotHandShape;
  upperLegL?: Vec3Tuple;
  lowerLegL?: Vec3Tuple;
  upperLegR?: Vec3Tuple;
  lowerLegR?: Vec3Tuple;
};

export type BotMotionSpec = {
  speed?: number;
  hipBob?: number;
  hipSway?: number;
  armSwing?: number;
  armPhase?: number;
  spineSway?: number;
  yawWave?: number;
  headNod?: number;
  jitter?: number;
};

export type BotActingBeat = {
  id: string;
  startSec: number;
  durationSec: number;
  action?: BotActionId;
  pose?: BotPoseSpec;
  motion?: BotMotionSpec;
  label: string;
  energy?: number;
  mirror?: boolean;
};

export type BotActingScript = {
  durationSeconds: number;
  source: 'groq' | 'grok' | 'local';
  startedAt: number;
  beats: BotActingBeat[];
};

export type BotClue = {
  text: string;
  hint?: string;
  maskLevel: number;
};

export type Player = {
  id: string;
  displayName: string;
  avatarColor: string;
  characterId: string;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  isDemo: boolean;
};

export type Challenge = {
  id: string;
  title: string;
  prompt: string;
  hint: string;
  category: string;
  poseTemplateId: string;
  durationSeconds: number;
  wordMask?: string;
  wordMeta?: string;
};

// Legacy submission types remain for backwards-compatible stored room snapshots.
export type ScoreSummary = {
  poseScore: number;
  holdScore: number;
  confidence: number;
  validFrameRatio: number;
  isDemoScore: boolean;
};
export type Submission = {
  id: string;
  playerId: string;
  challengeId: string;
  score: ScoreSummary;
  localVideoUrl?: string;
  hasClip: boolean;
  shared: boolean;
  skipped?: boolean;
  voteCount: number;
};
export type RoundRecord = {
  roundNumber: number;
  challenge: Challenge;
  submissions: Submission[];
  votes: Record<string, string>;
  poseWinnerId: string | null;
  crowdWinnerId: string | null;
  quip: string;
};
export type CreateRoomInput = { displayName: string; roundCount: 3 | 5 };
export type JoinRoomResult = { room: Room; playerId: string };
export type PoseEngine = {
  initialize(): Promise<void>;
  start(): void;
  stop(): void;
  getCurrentScore(): ScoreSummary | null;
  isReady(): boolean;
};

export type LiveMessage = {
  id: string;
  playerId: string;
  displayName: string;
  kind: 'guess' | 'comment';
  text: string;
  createdAt: number;
  matchScore?: number;
  hiddenFromOthers?: boolean;
  pointsAwarded?: number;
  isBestGuess?: boolean;
  judgedBy?: 'gemini' | 'local';
};
export type LiveTurnPlayerScore = {
  playerId: string;
  displayName: string;
  role: 'guesser' | 'performer';
  bestGuess: string | null;
  matchScore: number;
  basePoints: number;
  speedBonus: number;
  points: number;
};
export type LiveTurnResult = {
  turnNumber: number;
  prompt: string;
  performerId: string;
  performerName: string;
  winnerId: string | null;
  winnerName: string | null;
  winningGuess: string | null;
  matchScore: number;
  judgedBy: 'gemini' | 'local';
  message: string;
  completedAt: number;
  scores?: LiveTurnPlayerScore[];
};

export type Room = {
  code: string;
  hostPlayerId: string;
  players: Player[];
  roundCount: 3 | 5;
  gameCategory?: GameCategory;
  currentRound: number;
  status: RoomStatus;
  challenge: Challenge;
  activePlayerIds: string[];
  currentPlayerIndex: number;
  submissions: Submission[];
  votes: Record<string, string>;
  history: RoundRecord[];
  createdAt: number;
  turnNumber: number;
  totalTurnCount: number;
  turnPhase?: TurnPhase;
  choosingEndsAt?: number | null;
  turnEndsAt: number | null;
  turnResolvedAt: number | null;
  liveMessages: LiveMessage[];
  liveScores: Record<string, number>;
  turnHistory: LiveTurnResult[];
  lastTurnResult: LiveTurnResult | null;
  botClue?: BotClue | null;
  botScript?: BotActingScript | null;
};
export type PrivatePrompt = { title: string; prompt: string; hint: string; categoryLabel?: string; wordMask?: string; wordMeta?: string; turnEndsAt: number | null };
