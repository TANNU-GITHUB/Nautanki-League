export type RoomStatus = 'lobby' | 'playing' | 'voting' | 'results' | 'finished';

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
};

export type Room = {
  code: string;
  hostPlayerId: string;
  players: Player[];
  roundCount: 3 | 5;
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
  turnEndsAt: number | null;
  turnResolvedAt: number | null;
  liveMessages: LiveMessage[];
  liveScores: Record<string, number>;
  turnHistory: LiveTurnResult[];
  lastTurnResult: LiveTurnResult | null;
};
export type PrivatePrompt = { title: string; prompt: string; hint: string; turnEndsAt: number | null };
