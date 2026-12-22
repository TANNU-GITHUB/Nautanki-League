import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Socket } from 'socket.io-client';
import type { LiveMessage, Player, PrivatePrompt, Room } from '../types/game';
import type { LivePoseFrame } from '../types/pose';
import { useWebRTC } from '../hooks/useWebRTC';
import { usePoseTracker } from '../hooks/usePoseTracker';
import PlayerAvatar from '../components/game/PlayerAvatar';
import GameRoomScene from '../components/game/GameRoomScene';
import Icon from '../components/ui/Icon';
import { MAX_ROOM_PLAYERS } from '../constants/game';

type Props = {
  room: Room;
  localPlayerId: string;
  socket: Socket;
  onSendMessage: (kind: LiveMessage['kind'], text: string) => Promise<void>;
  onFinishTurn: (force: boolean) => Promise<void>;
  onAdvanceTurn: (turnNumber: number) => Promise<void>;
  onLeave: () => void;
};

export default function LiveGamePage({ room, localPlayerId, socket, onSendMessage, onFinishTurn, onAdvanceTurn, onLeave }: Props) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [privatePrompt, setPrivatePrompt] = useState<PrivatePrompt | null>(null);
  const [messageKind, setMessageKind] = useState<LiveMessage['kind']>('guess');
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [secondsRemaining, setSecondsRemaining] = useState(45);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const finishedTurnRef = useRef<number | null>(null);
  const advancedTurnRef = useRef<number | null>(null);

  const visiblePlayers = room.players.filter((player) => !player.isDemo).slice(0, MAX_ROOM_PLAYERS);
  const performerId = room.activePlayerIds[room.currentPlayerIndex];
  const performer = room.players.find((player) => player.id === performerId);
  const isPerformer = performerId === localPlayerId;
  const isResolved = Boolean(room.turnResolvedAt && room.lastTurnResult);
  const myGuesses = useMemo(() => room.liveMessages.filter((message) => message.playerId === localPlayerId && message.kind === 'guess').length, [room.liveMessages, localPlayerId]);
  const { remoteStreams, poseStore, sendPoseFrame } = useWebRTC(
    room.code,
    visiblePlayers,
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
    enabled: isPerformer && !isResolved,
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

  useEffect(() => {
    if (!isPerformer) setPrivatePrompt(null);
  }, [isPerformer, room.turnNumber]);

  useEffect(() => {
    if (!room.turnEndsAt) return;
    const update = () => setSecondsRemaining(Math.max(0, Math.ceil((room.turnEndsAt! - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 200);
    return () => window.clearInterval(timer);
  }, [room.turnEndsAt]);

  useEffect(() => {
    if (room.status !== 'playing' || room.turnResolvedAt || !room.turnEndsAt || secondsRemaining > 0) return;
    if (finishedTurnRef.current === room.turnNumber) return;
    finishedTurnRef.current = room.turnNumber;
    void onFinishTurn(false);
  }, [onFinishTurn, room.status, room.turnEndsAt, room.turnNumber, room.turnResolvedAt, secondsRemaining]);

  useEffect(() => {
    if (!room.turnResolvedAt || !room.turnEndsAt) return;
    const thisTurn = room.turnNumber;
    const wait = Math.max(0, room.turnEndsAt - Date.now());
    const timer = window.setTimeout(() => {
      if (advancedTurnRef.current === thisTurn) return;
      advancedTurnRef.current = thisTurn;
      void onAdvanceTurn(thisTurn);
    }, wait + 50);
    return () => window.clearTimeout(timer);
  }, [onAdvanceTurn, room.turnEndsAt, room.turnNumber, room.turnResolvedAt]);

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

  const orderedPlayers = [...visiblePlayers].sort((a, b) => Number(b.id === performerId) - Number(a.id === performerId));
  const guessCount = room.liveMessages.filter((message) => message.kind === 'guess').length;
  const canGuess = !isPerformer && !room.turnResolvedAt && myGuesses < 5;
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
      <div className="live-topline">
        <div>
          <span className="lobby-breadcrumb">PLAY / <b>LIVE GUESSING</b></span>
          <h1>Watch. Guess. <span>Win.</span></h1>
          <p>Take a seat, watch the room, and guess what the performer is acting out.</p>
        </div>
        <div className="live-top-actions">
          <span className="live-status-pill"><i /> LIVE VIDEO</span>
          <button className="text-button leave-button" onClick={onLeave}><Icon name="door" size={15} /> Leave</button>
        </div>
      </div>

      <div className="live-game-grid live-game-grid--room">
        <main className="live-main-column">
          <section className="live-stage-panel live-stage-panel--room">
            <div className="live-stage-header">
              <div><span className="eyebrow">ROUND {room.currentRound} OF {room.roundCount}</span><strong>Turn {room.turnNumber} / {room.totalTurnCount}</strong></div>
              <div className={`live-timer ${secondsRemaining <= 10 && !isResolved ? 'is-urgent' : ''}`}><Icon name="clock" size={16} /><b>{isResolved ? 'REVEAL' : `${secondsRemaining}s`}</b></div>
            </div>

            <div className="live-stream-strip" aria-label="Live player cameras">
              <div className={`live-stream-grid live-stream-grid--top live-stream-grid--${orderedPlayers.length}`}>
                {orderedPlayers.map((player) => <VideoTile
                  key={player.id}
                  player={player}
                  stream={player.id === localPlayerId ? localStream : remoteStreams[player.id] ?? null}
                  isLocal={player.id === localPlayerId}
                  isPerformer={player.id === performerId}
                />)}
              </div>
            </div>

            <div className="live-performer-banner live-performer-banner--room">
              <div className="live-performer-identity">
                {performer && <PlayerAvatar player={performer} size="md" />}
                <div><small>{isPerformer ? 'YOU ARE IN THE SPOTLIGHT' : 'NOW ACTING'}</small><strong>{performer?.displayName ?? 'Waiting for performer'}</strong></div>
              </div>
              <span className="live-viewer-count"><i /> {visiblePlayers.length} / {MAX_ROOM_PLAYERS} players live</span>
            </div>

            <div className="live-room-stage">
              <GameRoomScene players={visiblePlayers} performerId={performerId} poseStore={poseStore} />
              <div className="live-room-scene-tag"><span /> THE LIVING ROOM</div>
            </div>

            <div className="live-media-controls live-media-controls--room">
              <button className={`live-media-button ${cameraEnabled ? '' : 'is-off'}`} onClick={() => toggleTrack('video')} disabled={!localStream}><Icon name={cameraEnabled ? 'video' : 'video-off'} size={16} /> {cameraEnabled ? 'Camera on' : 'Camera off'}</button>
              <button className={`live-media-button ${micEnabled ? '' : 'is-off'}`} onClick={() => toggleTrack('audio')} disabled={!localStream}><Icon name={micEnabled ? 'mic' : 'mic-off'} size={16} /> {micEnabled ? 'Mic on' : 'Mic off'}</button>
              {poseLabel && <span className={`live-pose-pill ${poseStatus === 'tracking' && personDetected ? 'is-active' : ''}`}><i />{poseLabel}</span>}
              {isPerformer && !isResolved && <button className="live-finish-button" onClick={() => { finishedTurnRef.current = room.turnNumber; void onFinishTurn(true); }}>Finish my act <Icon name="arrow-right" size={15} /></button>}
              <span className="live-no-recording"><Icon name="shield-check" size={14} /> Live only · Not recorded</span>
            </div>
            {cameraError && <div className="live-camera-error"><span>{cameraError}</span><button onClick={() => window.location.reload()}>Retry</button></div>}
          </section>

          {isResolved && room.lastTurnResult && (
            <section className="live-round-reveal">
              <div className="live-reveal-icon"><Icon name="trophy" size={22} /></div>
              <div className="live-reveal-copy"><span className="eyebrow">THE ANSWER WAS</span><h2>{room.lastTurnResult.prompt}</h2><p>{room.lastTurnResult.message}</p></div>
              {room.lastTurnResult.winnerName && <div className="live-match-score"><strong>{room.lastTurnResult.matchScore}</strong><small>AI MATCH</small></div>}
              <div className="live-reveal-guess">{room.lastTurnResult.winningGuess ? `“${room.lastTurnResult.winningGuess}” — ${room.lastTurnResult.winnerName}` : 'No one guessed this one.'}</div>
              <small className="live-judge-method">Judge: {room.lastTurnResult.judgedBy === 'gemini' ? 'Gemini AI' : 'local matching fallback'} · Next turn starts automatically</small>
            </section>
          )}

          <section className="live-score-strip live-score-strip--room">
            <div className="live-score-strip-heading"><span className="eyebrow">LIVE LEADERBOARD</span><small>Points from closest guesses</small></div>
            {[...visiblePlayers].sort((a, b) => (room.liveScores[b.id] ?? 0) - (room.liveScores[a.id] ?? 0)).map((player, index) => (
              <div className="live-score-player" key={player.id}><span className="live-score-rank">{index + 1}</span><span className="live-score-dot" style={{ background: player.avatarColor }} /><b>{player.displayName}{player.id === localPlayerId ? ' (you)' : ''}</b><strong>{room.liveScores[player.id] ?? 0}</strong></div>
            ))}
          </section>
        </main>

        <aside className="live-chat-column live-chat-column--room">
          <section className="live-prompt-card">
            <span className="eyebrow">{isPerformer ? 'YOUR SECRET ACTING PROMPT' : 'YOUR MISSION'}</span>
            {isPerformer ? privatePrompt ? <><h2>{privatePrompt.title}</h2><p>{privatePrompt.prompt}</p><small>{privatePrompt.hint}</small></> : <><h2>Get ready…</h2><p>Your secret prompt is being sent privately. Keep this tab open.</p></> : <><h2>What are they acting?</h2><p>Watch the player sitting in the spotlight and type the closest answer you can think of.</p><small>You get up to five guesses each turn.</small></>}
          </section>

          <section className="live-chat-card">
            <div className="live-chat-heading"><div><span className="eyebrow">ROOM CHAT · {visiblePlayers.length} PLAYERS</span><h2>Guesses & comments</h2></div><span className="live-chat-count">{guessCount} guesses</span></div>
            <div className="live-chat-messages" aria-live="polite">
              {room.liveMessages.length === 0 && <div className="live-chat-empty"><span>✳</span><b>The chat is open!</b><small>Drop a guess or cheer on the performer.</small></div>}
              {room.liveMessages.map((message) => <ChatMessage key={message.id} message={message} resolved={Boolean(room.turnResolvedAt)} isMine={message.playerId === localPlayerId} />)}
              <div ref={messagesEndRef} />
            </div>
            <form className="live-chat-form" onSubmit={(event) => void submitMessage(event)}>
              <div className="live-chat-mode"><button type="button" className={messageKind === 'guess' ? 'is-selected' : ''} onClick={() => setMessageKind('guess')} disabled={!canGuess}>{isPerformer ? 'Performer' : `Guess (${Math.max(0, 5 - myGuesses)} left)`}</button><button type="button" className={messageKind === 'comment' ? 'is-selected' : ''} onClick={() => setMessageKind('comment')} disabled={Boolean(room.turnResolvedAt)}>Comment</button></div>
              <div className="live-chat-compose"><input value={messageText} onChange={(event) => setMessageText(event.target.value)} placeholder={messageKind === 'guess' ? 'Type your guess here…' : 'Write a comment…'} maxLength={140} disabled={Boolean(room.turnResolvedAt) || (messageKind === 'guess' && !canGuess)} /><button type="submit" aria-label="Send message" disabled={!messageText.trim() || sending || Boolean(room.turnResolvedAt) || (messageKind === 'guess' && !canGuess)}><span>SEND</span><Icon name="send" size={14} /></button></div>
              <small>{messageKind === 'guess' ? 'The AI scores guesses when the turn ends.' : 'Keep it friendly. 140 characters max.'}</small>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}

function VideoTile({ player, stream, isLocal, isPerformer }: { player: Player; stream: MediaStream | null; isLocal: boolean; isPerformer: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);
  return (
    <article className={`live-video-tile live-stream-tile ${isPerformer ? 'is-performer' : ''} ${isLocal ? 'is-local' : ''}`}>

      {stream ? <video ref={videoRef} autoPlay playsInline muted={isLocal} /> : <div className="live-video-placeholder"><PlayerAvatar player={player} size="lg" /><span>{isLocal ? 'Starting your camera…' : 'Connecting video…'}</span></div>}
      <div className="live-video-name"><span className="live-video-dot" />{player.displayName}{isLocal ? ' · you' : ''}{isPerformer ? ' · ACTING' : ''}</div>
      {isPerformer && <span className="live-spotlight-tag">SPOTLIGHT</span>}
    </article>
  );
}

function ChatMessage({ message, resolved, isMine }: { message: LiveMessage; resolved: boolean; isMine: boolean }) {
  return (
    <div className={`live-chat-message ${message.kind === 'guess' ? 'is-guess' : 'is-comment'} ${isMine ? 'is-mine' : ''}`}>
      <div><b>{message.displayName}{isMine ? ' · you' : ''}</b><span>{message.kind === 'guess' ? 'GUESS' : 'CHAT'}</span></div>
      <p>{message.text}</p>
      {resolved && message.kind === 'guess' && <small>{message.matchScore ?? 0}% match</small>}
    </div>
  );
}
