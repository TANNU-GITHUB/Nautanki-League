import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Socket } from 'socket.io-client';
import type { GameCategory, LiveMessage, Player, PrivatePrompt, Room } from '../types/game';
import type { LivePoseFrame } from '../types/pose';
import { sampleBotActingScript, type SampledBotAct } from '../pose/botActor';
import { useWebRTC } from '../hooks/useWebRTC';
import { usePoseTracker } from '../hooks/usePoseTracker';
import PlayerAvatar from '../components/game/PlayerAvatar';
import GameRoomScene from '../components/game/GameRoomScene';
import Icon from '../components/ui/Icon';
import Modal from '../components/ui/Modal';
import { GAME_CATEGORIES, MAX_ROOM_PLAYERS } from '../constants/game';

type Props = {
  room: Room;
  localPlayerId: string;
  socket: Socket;
  onSendMessage: (kind: LiveMessage['kind'], text: string) => Promise<void>;
  onChooseCategory: (category: GameCategory, auto?: boolean) => Promise<void>;
  onFinishTurn: (force: boolean) => Promise<void>;
  onAdvanceTurn: (turnNumber: number) => Promise<void>;
  onLeave: () => void;
};

export default function LiveGamePage({ room, localPlayerId, socket, onSendMessage, onChooseCategory, onFinishTurn, onAdvanceTurn }: Props) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [privatePrompt, setPrivatePrompt] = useState<PrivatePrompt | null>(null);
  const [messageKind, setMessageKind] = useState<LiveMessage['kind']>('guess');
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [choosingCategory, setChoosingCategory] = useState(false);
  const [botActState, setBotActState] = useState<SampledBotAct | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const finishedTurnKeyRef = useRef<string | null>(null);
  const advancedTurnKeyRef = useRef<string | null>(null);
  const autoChosenTurnKeyRef = useRef<string | null>(null);

  const visiblePlayers = room.players.slice(0, MAX_ROOM_PLAYERS);
  const humanPlayers = useMemo(() => visiblePlayers.filter((player) => !player.isDemo), [visiblePlayers]);
  const performerId = room.activePlayerIds[room.currentPlayerIndex];
  const performer = room.players.find((player) => player.id === performerId);
  const isPerformer = performerId === localPlayerId;
  const isBotPerformer = Boolean(performer?.isDemo);
  const isHost = room.hostPlayerId === localPlayerId;
  const isChoosing = room.turnPhase === 'choosing';
  const isResolved = Boolean(room.turnResolvedAt && room.lastTurnResult);
  const myGuesses = useMemo(() => room.liveMessages.filter((message) => message.playerId === localPlayerId && message.kind === 'guess').length, [room.liveMessages, localPlayerId]);
  const { remoteStreams, poseStore, sendPoseFrame } = useWebRTC(
    room.code,
    humanPlayers,
    localPlayerId,
    socket,
    localStream,
    Boolean(localStream || cameraError),
  );
  const handlePoseFrame = useCallback(
    (frame: LivePoseFrame) => {
      poseStore.set(localPlayerId, frame);
      sendPoseFrame(frame);
    },
    [localPlayerId, poseStore, sendPoseFrame],
  );
  const { status: poseStatus, personDetected } = usePoseTracker({
    stream: localStream,
    enabled: isPerformer && !isChoosing && !isResolved,
    cameraEnabled,
    onPoseFrame: handlePoseFrame,
  });

  useEffect(() => {
    let active = true;
    async function enableMedia() {
      if (!window.isSecureContext) {
        setCameraError('Camera and microphone access requires HTTPS. Use localhost on this computer or open the game over HTTPS on other devices.');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera is not supported in this browser. Open the game in a recent Chrome, Safari, or Firefox browser.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: true });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);
        setCameraError('');
      } catch (error) {
        if (!active) return;
        const name = error instanceof DOMException ? error.name : '';
        setCameraError(name === 'NotAllowedError'
          ? 'Camera or microphone permission was blocked. Allow access in your browser settings and retry.'
          : name === 'NotFoundError'
            ? 'No camera or microphone was found on this device.'
            : 'Could not start your live camera. Check that another app is not using it, then retry.');
      }
    }
    void enableMedia();
    return () => {
      active = false;
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onPrompt = (prompt: PrivatePrompt) => setPrivatePrompt(prompt);
    socket.on('live:prompt', onPrompt);
    // Re-watch after mounting so a prompt emitted just before this page rendered is not missed.
    socket.emit('room:watch', { roomCode: room.code });
    return () => { socket.off('live:prompt', onPrompt); };
  }, [room.code, socket]);

  const visiblePrivatePrompt =
    isPerformer && !isChoosing && privatePrompt && (!room.turnEndsAt || privatePrompt.turnEndsAt === room.turnEndsAt)
      ? privatePrompt
      : null;

  useEffect(() => {
    if (!isPerformer || isChoosing || isResolved || visiblePrivatePrompt) return;
    const retry = window.setTimeout(() => {
      socket.emit('room:watch', { roomCode: room.code });
    }, 350);
    return () => window.clearTimeout(retry);
  }, [isChoosing, isPerformer, isResolved, room.code, socket, visiblePrivatePrompt]);

  useEffect(() => {
    if (!room.turnEndsAt && !(isChoosing && room.choosingEndsAt)) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [isChoosing, room.choosingEndsAt, room.turnEndsAt]);

  useEffect(() => {
    if (!isBotPerformer || isResolved || !room.botScript) {
      return;
    }
    const script = room.botScript;
    const tick = () => setBotActState(sampleBotActingScript(script, Date.now()));
    const timer = window.setInterval(tick, 180);
    const first = window.setTimeout(tick, 0);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [isBotPerformer, isResolved, room.botScript]);

  // Client backup for choosing timeout (server timer handles it automatically; this retries if needed).
  useEffect(() => {
    if (room.status !== 'playing' || !isChoosing || !room.choosingEndsAt) return;
    const turnKey = `${room.turnNumber}:${room.choosingEndsAt}`;
    const delay = Math.max(0, room.choosingEndsAt - Date.now()) + 700;
    const timeout = window.setTimeout(() => {
      if (autoChosenTurnKeyRef.current === turnKey) return;
      autoChosenTurnKeyRef.current = turnKey;
      void onChooseCategory('mix', true);
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [isChoosing, onChooseCategory, room.choosingEndsAt, room.status, room.turnNumber]);

  // Client backup for acting turn end (server timer finishes on time; this guarantees recovery without stale state).
  useEffect(() => {
    if (room.status !== 'playing' || isChoosing || room.turnResolvedAt || !room.turnEndsAt) return;
    const turnKey = `${room.turnNumber}:${room.turnEndsAt}`;
    const delay = Math.max(0, room.turnEndsAt - Date.now()) + 700;
    let retryTimer: number | undefined;
    const timeout = window.setTimeout(() => {
      if (finishedTurnKeyRef.current !== turnKey) {
        finishedTurnKeyRef.current = turnKey;
        void onFinishTurn(false);
      }
      retryTimer = window.setInterval(() => {
        void onFinishTurn(false);
      }, 2000);
    }, delay);
    return () => {
      window.clearTimeout(timeout);
      if (retryTimer !== undefined) window.clearInterval(retryTimer);
    };
  }, [isChoosing, onFinishTurn, room.status, room.turnEndsAt, room.turnNumber, room.turnResolvedAt]);

  // Client backup for advancing from reveal to next player's turn.
  useEffect(() => {
    if (room.status !== 'playing' || !room.turnResolvedAt || !room.turnEndsAt) return;
    const thisTurn = room.turnNumber;
    const turnKey = `${thisTurn}:${room.turnEndsAt}`;
    const delay = Math.max(0, room.turnEndsAt - Date.now()) + 700;
    let retryTimer: number | undefined;
    const timeout = window.setTimeout(() => {
      if (advancedTurnKeyRef.current !== turnKey) {
        advancedTurnKeyRef.current = turnKey;
        void onAdvanceTurn(thisTurn);
      }
      retryTimer = window.setInterval(() => {
        void onAdvanceTurn(thisTurn);
      }, 2000);
    }, delay);
    return () => {
      window.clearTimeout(timeout);
      if (retryTimer !== undefined) window.clearInterval(retryTimer);
    };
  }, [onAdvanceTurn, room.status, room.turnEndsAt, room.turnNumber, room.turnResolvedAt]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [room.liveMessages.length]);

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = messageText.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      await onSendMessage(messageKind, value);
      setMessageText('');
    } finally {
      setSending(false);
    }
  }

  function toggleTrack(kind: 'video' | 'audio') {
    if (!localStream) return;
    const tracks = kind === 'video' ? localStream.getVideoTracks() : localStream.getAudioTracks();
    const nextEnabled = tracks.some((track) => !track.enabled);
    tracks.forEach((track) => { track.enabled = nextEnabled; });
    if (kind === 'video') setCameraEnabled(nextEnabled);
    else setMicEnabled(nextEnabled);
  }

  async function pickCategory(category: GameCategory) {
    if (choosingCategory || !isPerformer || !isChoosing) return;
    setChoosingCategory(true);
    try {
      if (room.choosingEndsAt) {
        autoChosenTurnKeyRef.current = `${room.turnNumber}:${room.choosingEndsAt}`;
      }
      await onChooseCategory(category, false);
    } finally {
      setChoosingCategory(false);
    }
  }

  const secondsRemaining = room.turnEndsAt ? Math.max(0, Math.ceil((room.turnEndsAt - nowMs) / 1000)) : 45;
  const chooseSecondsRemaining = isChoosing && room.choosingEndsAt ? Math.max(0, Math.ceil((room.choosingEndsAt - nowMs) / 1000)) : 15;
  const orderedPlayers = [...visiblePlayers].sort((a, b) => Number(b.id === performerId) - Number(a.id === performerId));
  const guessCount = room.liveMessages.filter((message) => message.kind === 'guess').length;
  const canGuess = !isPerformer && !isChoosing && !room.turnResolvedAt && myGuesses < 5;
  const activeMask = room.challenge.wordMask || visiblePrivatePrompt?.wordMask || '';
  const activeWordMeta = room.challenge.wordMeta || visiblePrivatePrompt?.wordMeta || '';
  const activeHint = room.challenge.hint || room.botClue?.hint || '';
  const hintUnlockSeconds = Math.max(0, secondsRemaining - 30);
  const activeTheme = (isPerformer ? visiblePrivatePrompt?.categoryLabel : room.challenge.category) || room.challenge.category;
  const correctGuessers = useMemo(
    () => (room.lastTurnResult?.scores ?? []).filter((entry) => entry.role === 'guesser' && entry.matchScore >= 50),
    [room.lastTurnResult],
  );
  const leaderboard = useMemo(
    () => [...visiblePlayers].sort((a, b) => (room.liveScores[b.id] ?? 0) - (room.liveScores[a.id] ?? 0)),
    [visiblePlayers, room.liveScores],
  );
  const poseLabel =
    poseStatus === 'tracking'
      ? personDetected
        ? 'Avatar copying your moves'
        : 'Step into view to mimic'
      : poseStatus === 'loading'
        ? 'Starting motion tracker…'
        : poseStatus === 'paused'
          ? 'Camera off · idle pose'
          : poseStatus === 'error'
            ? 'Motion tracker unavailable'
            : null;

  return (
    <div className="live-game-page page-wrap live-room-layout">
      {/* Centered square live cameras */}
      <section className="live-stream-strip live-stream-strip--full" aria-label="Live player cameras">
        <div className={`live-stream-grid live-stream-grid--top live-stream-grid--${orderedPlayers.length}`}>
          {orderedPlayers.map((player) => (
            <VideoTile
              key={player.id}
              player={player}
              stream={player.id === localPlayerId ? localStream : remoteStreams[player.id] ?? null}
              isLocal={player.id === localPlayerId}
              isPerformer={player.id === performerId}
              botBeatLabel={player.id === performerId && player.isDemo && !isResolved ? botActState?.activeBeat.label ?? null : null}
            />
          ))}
        </div>
      </section>

      {/* Word, Theme, Letter Count, Blanks & Hint bar between Live Streams and Room */}
      <section className="live-clue-bar" aria-label="Turn theme, blanks, and hint">
        <div className="live-clue-meta">
          <span className="live-clue-theme">{activeTheme}</span>
          <span className="live-clue-turn">Round {room.currentRound}/{room.roundCount} · Turn {room.turnNumber}/{room.totalTurnCount}</span>
          {!isChoosing && activeWordMeta && (
            <span className="live-clue-counts">{activeWordMeta}</span>
          )}
        </div>

        <div className="live-clue-center">
          {isChoosing ? (
            <div className="live-clue-waiting">
              <strong>{isPerformer ? 'Pick a theme in the popup to start your turn!' : `${performer?.displayName ?? 'Performer'} is choosing a theme…`}</strong>
            </div>
          ) : isResolved && room.lastTurnResult ? (
            <div className="live-clue-reveal-inline">
              <span className="eyebrow">THE WORD WAS</span>
              <strong>{room.lastTurnResult.prompt}</strong>
              <small>{room.lastTurnResult.message}</small>
            </div>
          ) : (
            <>
              {isPerformer && (
                <div className="live-clue-secret-word">
                  <span className="eyebrow">YOUR WORD</span>
                  <strong>{visiblePrivatePrompt?.title ?? 'Loading…'}</strong>
                </div>
              )}
              {activeMask && (
                <div className="live-word-mask live-word-mask--bar" aria-label="Letter blanks">
                  {activeMask}
                </div>
              )}
              {activeHint ? (
                <p className="live-clue-hint"><b>Hint:</b> {activeHint}</p>
              ) : (
                hintUnlockSeconds > 0 && <span className="live-clue-hint-pending">Hint in {hintUnlockSeconds}s</span>
              )}
            </>
          )}
        </div>

        <div className="live-clue-right">
          <div className={`live-timer ${(isChoosing ? chooseSecondsRemaining <= 5 : secondsRemaining <= 10) && !isResolved ? 'is-urgent' : ''}`}>
            <Icon name="clock" size={16} />
            <b>{isResolved ? `NEXT ${secondsRemaining}s` : isChoosing ? `PICK ${chooseSecondsRemaining}s` : `${secondsRemaining}s`}</b>
          </div>
        </div>
      </section>

      <div className="live-game-grid live-game-grid--room">
        <main className="live-main-column">
          <section className="live-stage-panel live-stage-panel--room">
            <div className="live-performer-banner live-performer-banner--room">
              <div className="live-performer-identity">
                {performer && <PlayerAvatar player={performer} size="md" />}
                <div><small>{isPerformer ? 'YOU ARE IN THE SPOTLIGHT' : 'NOW ACTING'}</small><strong>{performer?.displayName ?? 'Waiting for performer'}</strong></div>
              </div>
              <span className="live-viewer-count"><i /> {visiblePlayers.length} / {MAX_ROOM_PLAYERS} players live</span>
            </div>

            <div className="live-room-stage">
              <GameRoomScene players={visiblePlayers} performerId={performerId} poseStore={poseStore} botScript={!isResolved && isBotPerformer ? room.botScript : null} />
              <div className="live-room-scene-tag"><span /> THE LIVING ROOM</div>
              {isResolved && room.lastTurnResult && (
                <div className="live-stage-reveal-overlay" role="status" aria-live="polite">
                  <div className="live-stage-reveal-card">
                    <div className="live-stage-reveal-top">
                      <div className="live-reveal-icon"><Icon name="trophy" size={20} /></div>
                      <div>
                        <span className="eyebrow">TURN {room.turnNumber} COMPLETE · THE WORD WAS</span>
                        <h2>{room.lastTurnResult.prompt}</h2>
                      </div>
                      <span className="live-stage-next-pill">Next in {secondsRemaining}s</span>
                    </div>

                    <div className="live-stage-reveal-columns">
                      <div className="live-stage-reveal-box">
                        <span className="eyebrow">WHO GUESSED IT CORRECTLY</span>
                        {correctGuessers.length > 0 ? (
                          <div className="live-correct-list">
                            {correctGuessers.map((entry) => (
                              <div className="live-correct-row" key={entry.playerId}>
                                <b>{entry.displayName}{entry.playerId === localPlayerId ? ' (you)' : ''}</b>
                                <span>{entry.matchScore === 100 ? 'Exact!' : `${entry.matchScore}%`}</span>
                                <strong>+{entry.points} pts</strong>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="live-no-correct">No one guessed it correctly this turn.</p>
                        )}
                      </div>

                      <div className="live-stage-reveal-box">
                        <span className="eyebrow">LEADERBOARD</span>
                        <div className="live-overlay-leaderboard">
                          {leaderboard.map((player, index) => (
                            <div className={`live-overlay-lb-row ${player.id === localPlayerId ? 'is-you' : ''}`} key={player.id}>
                              <span className="live-score-rank">#{index + 1}</span>
                              <span className="live-score-dot" style={{ background: player.avatarColor }} />
                              <b>{player.displayName}{player.id === localPlayerId ? ' (you)' : ''}{player.isDemo ? ' · BOT' : ''}</b>
                              <strong>{room.liveScores[player.id] ?? 0} pts</strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="live-media-controls live-media-controls--room">
              <button className={`live-media-button ${cameraEnabled ? '' : 'is-off'}`} onClick={() => toggleTrack('video')} disabled={!localStream}><Icon name={cameraEnabled ? 'video' : 'video-off'} size={16} /> {cameraEnabled ? 'Camera on' : 'Camera off'}</button>
              <button className={`live-media-button ${micEnabled ? '' : 'is-off'}`} onClick={() => toggleTrack('audio')} disabled={!localStream}><Icon name={micEnabled ? 'mic' : 'mic-off'} size={16} /> {micEnabled ? 'Mic on' : 'Mic off'}</button>
              {poseLabel && <span className={`live-pose-pill ${poseStatus === 'tracking' && personDetected ? 'is-active' : ''}`}><i />{poseLabel}</span>}
              {isPerformer && !isChoosing && !isResolved && <button className="live-finish-button" onClick={() => { if (room.turnEndsAt) finishedTurnKeyRef.current = `${room.turnNumber}:${room.turnEndsAt}`; void onFinishTurn(true); }}>Finish my act <Icon name="arrow-right" size={15} /></button>}
              {isBotPerformer && isHost && !isChoosing && !isResolved && <button className="live-finish-button" onClick={() => { if (room.turnEndsAt) finishedTurnKeyRef.current = `${room.turnNumber}:${room.turnEndsAt}`; void onFinishTurn(true); }}>Reveal answer <Icon name="arrow-right" size={15} /></button>}
              <span className="live-no-recording"><Icon name="shield-check" size={14} /> Live only · Not recorded</span>
            </div>
            {cameraError && <div className="live-camera-error"><span>{cameraError}</span><button onClick={() => window.location.reload()}>Retry</button></div>}
          </section>
        </main>

        <aside className="live-chat-column live-chat-column--room">
          <section className="live-chat-card">
            <div className="live-chat-heading"><div><span className="eyebrow">ROOM CHAT · {visiblePlayers.length} PLAYERS</span><h2>Guesses & comments</h2></div><span className="live-chat-count">{guessCount} guesses</span></div>
            <div className="live-chat-messages" aria-live="polite">
              {room.liveMessages.length === 0 && <div className="live-chat-empty"><span>✳</span><b>The chat is open!</b><small>Drop a guess or cheer on the performer.</small></div>}
              {room.liveMessages.map((message) => <ChatMessage key={message.id} message={message} resolved={Boolean(room.turnResolvedAt)} isMine={message.playerId === localPlayerId} />)}
              <div ref={messagesEndRef} />
            </div>
            <form className="live-chat-form" onSubmit={(event) => void submitMessage(event)}>
              <div className="live-chat-mode"><button type="button" className={messageKind === 'guess' ? 'is-selected' : ''} onClick={() => setMessageKind('guess')} disabled={!canGuess}>{isPerformer ? 'Performer' : `Guess (${Math.max(0, 5 - myGuesses)} left)`}</button><button type="button" className={messageKind === 'comment' ? 'is-selected' : ''} onClick={() => setMessageKind('comment')} disabled={Boolean(room.turnResolvedAt) || isChoosing}>Comment</button></div>
              <div className="live-chat-compose"><input value={messageText} onChange={(event) => setMessageText(event.target.value)} placeholder={isChoosing ? 'Waiting for theme choice…' : messageKind === 'guess' ? 'Type your guess here…' : 'Write a comment…'} maxLength={140} disabled={Boolean(room.turnResolvedAt) || isChoosing || (messageKind === 'guess' && !canGuess)} /><button type="submit" aria-label="Send message" disabled={!messageText.trim() || sending || Boolean(room.turnResolvedAt) || isChoosing || (messageKind === 'guess' && !canGuess)}><span>SEND</span><Icon name="send" size={14} /></button></div>
              <small>{messageKind === 'guess' ? 'Close guesses stay private to you. Faster right guesses earn more points.' : 'Keep it friendly in room chat.'}</small>
            </form>
          </section>
        </aside>
      </div>

      {/* Theme Selection Dialog Box Popup for Active Performer */}
      {room.status === 'playing' && isChoosing && isPerformer && (
        <Modal
          title="Choose your theme"
          description={`Pick what you want to act out this turn (${chooseSecondsRemaining}s remaining).`}
          dismissible={false}
          width="540px"
        >
          <div className="theme-modal-content">
            <div className="theme-modal-grid">
              {GAME_CATEGORIES.map((category) => (
                <button
                  type="button"
                  key={category.id}
                  className="theme-modal-option"
                  disabled={choosingCategory}
                  onClick={() => void pickCategory(category.id)}
                >
                  <span className="theme-modal-emoji">{category.emoji}</span>
                  <div>
                    <b>{category.label}</b>
                    <small>{category.description}</small>
                  </div>
                </button>
              ))}
            </div>
            <p className="theme-modal-footer">
              {choosingCategory ? 'Generating your word…' : `Auto-picks Mix in ${chooseSecondsRemaining}s if no theme is selected.`}
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}

function VideoTile({ player, stream, isLocal, isPerformer, botBeatLabel }: { player: Player; stream: MediaStream | null; isLocal: boolean; isPerformer: boolean; botBeatLabel?: string | null }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);
  return (
    <article className={`live-video-tile live-stream-tile ${isPerformer ? 'is-performer' : ''} ${isLocal ? 'is-local' : ''}`}>

      {player.isDemo ? <div className="live-video-placeholder live-video-placeholder--bot"><PlayerAvatar player={player} size="lg" /><span>{isPerformer ? (botBeatLabel || 'Performing loop…') : 'AI Bot player'}</span></div> : stream ? <video ref={videoRef} autoPlay playsInline muted={isLocal} /> : <div className="live-video-placeholder"><PlayerAvatar player={player} size="lg" /><span>{isLocal ? 'Starting your camera…' : 'Connecting video…'}</span></div>}
      <div className="live-video-name"><span className="live-video-dot" />{player.displayName}{player.isDemo ? ' · BOT' : ''}{isLocal ? ' · you' : ''}{isPerformer ? ' · ACTING' : ''}</div>
      {isPerformer && <span className="live-spotlight-tag">SPOTLIGHT</span>}
    </article>
  );
}

function ChatMessage({ message, resolved, isMine }: { message: LiveMessage; resolved: boolean; isMine: boolean }) {
  const isPrivate = Boolean(message.hiddenFromOthers);
  return (
    <div className={`live-chat-message ${message.kind === 'guess' ? 'is-guess' : 'is-comment'} ${isMine ? 'is-mine' : ''} ${isPrivate ? 'is-private' : ''}`}>
      <div>
        <b>{message.displayName}{isMine ? ' · you' : ''}</b>
        <span>{message.kind === 'guess' ? 'GUESS' : 'CHAT'}</span>
        {isPrivate && <em className="live-chat-private-badge">ONLY YOU</em>}
      </div>
      <p>{message.text}</p>
      {!resolved && isPrivate && <small className="is-private-note">Private — visible only to you</small>}
      {resolved && message.kind === 'guess' && (
        <small>
          {message.matchScore ?? 0}% match
          {message.isBestGuess && (message.pointsAwarded ?? 0) > 0 ? ` · +${message.pointsAwarded} pts (best)` : ''}
          {isPrivate ? ' · only you' : ''}
        </small>
      )}
      {resolved && message.kind !== 'guess' && isPrivate && <small className="is-private-note">Close match — only you could see this</small>}
    </div>
  );
}
