import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import BrandLogo from './components/layout/BrandLogo';
import RoomHeader from './components/layout/RoomHeader';
import Icon from './components/ui/Icon';
import Modal from './components/ui/Modal';
import Toast from './components/ui/Toast';
import LandingPage from './pages/LandingPage';
import LobbyPage from './pages/LobbyPage';
import LiveGamePage from './pages/LiveGamePage';
import LiveResultsPage from './pages/LiveResultsPage';
import type { GameCategory, LiveMessage, Room } from './types/game';
import {
  addBotsApi, advanceLiveTurnApi, chooseTurnCategoryApi, createRoomApi, finishLiveTurnApi, getGuestToken, getRoomApi,
  joinRoomApi, leaveRoomApi, normalizeRoomCode, removeBotApi, replayMatchApi, resetRoomApi,
  sendLiveMessageApi, setCharacterApi, setReadyApi, setRoundCountApi, startMatchApi,
} from './services/gameApi';
import { useBackendConnection } from './hooks/useBackendConnection';

type RoomRoute = { code: string; page: 'lobby' | 'live' | 'results' };
type ModalName = 'create' | 'join' | null;
type ConfirmName = 'leave' | 'reset' | null;

function parseRoomRoute(path: string): RoomRoute | null {
  const match = path.match(/^\/room\/([A-Z0-9]{6})\/(lobby|live|results)\/?$/i);
  return match ? { code: normalizeRoomCode(match[1]), page: match[2].toLowerCase() as RoomRoute['page'] } : null;
}

export default function App() {
  const backendConnection = useBackendConnection();
  const [path, setPath] = useState(window.location.pathname);
  const [room, setRoom] = useState<Room | null>(null);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [loadingRoom, setLoadingRoom] = useState(() => Boolean(parseRoomRoute(window.location.pathname)));
  const [modal, setModal] = useState<ModalName>(null);
  const [confirm, setConfirm] = useState<ConfirmName>(null);
  const [toastMessage, setToastMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [displayName, setDisplayName] = useState('Guest Player');
  const [joinName, setJoinName] = useState('Guest Player');
  const [joinCode, setJoinCode] = useState('');
  const [roundCount, setRoundCount] = useState<3 | 5>(3);
  const [busy, setBusy] = useState(false);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    setPath(nextPath);
  }, []);
  const showToast = useCallback((message: string) => setToastMessage(message), []);
  const route = useMemo(() => parseRoomRoute(path), [path]);
  const currentRoom = route && room?.code === route.code ? room : null;

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    let active = true;
    if (!route) {
      setLoadingRoom(false);
      return () => { active = false; };
    }
    if (room?.code === route.code) return () => { active = false; };
    setLoadingRoom(true);
    getRoomApi(route.code)
      .then((result) => {
        if (!active) return;
        setRoom(result.room);
        setLocalPlayerId(result.playerId);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setRoom(null);
        setLocalPlayerId(null);
        setToastMessage(error instanceof Error ? error.message : 'Could not load this room.');
      })
      .finally(() => { if (active) setLoadingRoom(false); });
    return () => { active = false; };
  }, [route?.code, room?.code]);

  useEffect(() => {
    const socket = backendConnection.socketClient;
    const token = getGuestToken();
    if (!route || !localPlayerId || !token) return;
    socket.auth = { token };
    const onConnect = () => socket.emit('room:watch', { roomCode: route.code });
    const onUpdated = (updatedRoom: Room) => {
      if (!updatedRoom || updatedRoom.code !== route.code) return;
      setRoom(updatedRoom);
      const targetPage = updatedRoom.status === 'lobby' ? 'lobby' : updatedRoom.status === 'playing' ? 'live' : 'results';
      const visiblePage = parseRoomRoute(window.location.pathname)?.page;
      if (visiblePage !== targetPage) navigate(`/room/${route.code}/${targetPage}`);
    };
    const onClosed = () => {
      setRoom(null);
      setLocalPlayerId(null);
      navigate('/');
      setToastMessage('The host closed this room.');
    };
    const onRoomError = (payload: { message?: string }) => {
      if (payload?.message) setToastMessage(payload.message);
    };
    socket.on('connect', onConnect);
    socket.on('room:updated', onUpdated);
    socket.on('room:closed', onClosed);
    socket.on('room:error', onRoomError);
    if (socket.connected) {
      socket.disconnect();
      socket.connect();
    } else socket.connect();
    return () => {
      socket.emit('room:unwatch', { roomCode: route.code });
      socket.off('connect', onConnect);
      socket.off('room:updated', onUpdated);
      socket.off('room:closed', onClosed);
      socket.off('room:error', onRoomError);
    };
  }, [route?.code, localPlayerId, backendConnection.socketClient, navigate]);

  useEffect(() => {
    document.title = route ? `Room ${route.code} · Nautanki League` : 'Nautanki League — Live Guessing Game';
  }, [route]);

  function openCreate() { setFormError(''); setModal('create'); }
  function openJoin() { setFormError(''); setModal('join'); }

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = displayName.trim() || 'Guest Player';
    if (name.length < 2 || name.length > 18) { setFormError('Use a display name between 2 and 18 characters.'); return; }
    setBusy(true);
    try {
      const created = await createRoomApi(name, roundCount, 'mix');
      setRoom(created.room);
      setLocalPlayerId(created.playerId);
      setModal(null);
      setDisplayName('Guest Player');
      navigate(`/room/${created.room.code}/lobby`);
      showToast('Your room is ready. Invite friends or add bots!');
    } catch (error) { setFormError(error instanceof Error ? error.message : 'Could not create the room.'); }
    finally { setBusy(false); }
  }

  async function handleJoinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = joinName.trim();
    const code = normalizeRoomCode(joinCode);
    if (name.length < 2 || name.length > 18) { setFormError('Use a display name between 2 and 18 characters.'); return; }
    if (!/^[A-Z0-9]{6}$/.test(code)) { setFormError('Enter a six-character room code.'); return; }
    setBusy(true);
    try {
      const joined = await joinRoomApi(code, name);
      setRoom(joined.room);
      setLocalPlayerId(joined.playerId);
      setModal(null);
      setJoinName('Guest Player');
      setJoinCode('');
      navigate(`/room/${joined.room.code}/lobby`);
      showToast(`You joined room ${joined.room.code}`);
    } catch (error) { setFormError(error instanceof Error ? error.message : 'Could not join that room.'); }
    finally { setBusy(false); }
  }

  const handleStart = useCallback(async () => {
    if (!currentRoom) return;
    try {
      const started = await startMatchApi(currentRoom.code);
      setRoom(started);
      navigate(`/room/${currentRoom.code}/live`);
    } catch (error) { showToast(error instanceof Error ? error.message : 'The game could not start.'); }
  }, [currentRoom, navigate, showToast]);

  const handleChooseCategory = useCallback(async (category: GameCategory, auto = false) => {
    if (!currentRoom) return;
    try { const updated = await chooseTurnCategoryApi(currentRoom.code, category, auto); setRoom(updated); }
    catch (error) {
      if (error instanceof Error && !error.message.includes('active performer')) showToast(error.message);
    }
  }, [currentRoom, showToast]);

  const handleSendMessage = useCallback(async (kind: LiveMessage['kind'], text: string) => {
    if (!currentRoom) return;
    try { const updated = await sendLiveMessageApi(currentRoom.code, kind, text); setRoom(updated); }
    catch (error) { showToast(error instanceof Error ? error.message : 'Could not send your message.'); throw error; }
  }, [currentRoom, showToast]);

  const handleFinishTurn = useCallback(async (force: boolean) => {
    if (!currentRoom) return;
    try { const updated = await finishLiveTurnApi(currentRoom.code, force); setRoom(updated); }
    catch (error) {
      // Other players can reach the timer at almost the same moment; the first request resolves it.
      if (error instanceof Error && !error.message.includes('timer has not finished')) showToast(error.message);
    }
  }, [currentRoom, showToast]);

  const handleAdvanceTurn = useCallback(async (turnNumber: number) => {
    if (!currentRoom) return;
    try { const updated = await advanceLiveTurnApi(currentRoom.code, turnNumber); setRoom(updated); }
    catch (error) { if (error instanceof Error && !error.message.includes('reveal is still')) showToast(error.message); }
  }, [currentRoom, showToast]);

  async function mutateRoom(action: () => Promise<Room>, successMessage?: string) {
    if (!currentRoom) return;
    try {
      const updated = await action();
      setRoom(updated);
      if (successMessage) showToast(successMessage);
    } catch (error) { showToast(error instanceof Error ? error.message : 'Could not update this room.'); }
  }

  async function handleCopyRoomCode() {
    if (!currentRoom) return;
    try { await navigator.clipboard.writeText(currentRoom.code); showToast('Room code copied'); }
    catch { showToast(`Room code: ${currentRoom.code}`); }
  }

  async function handleGoHome() {
    if (currentRoom) {
      try { await leaveRoomApi(currentRoom.code); }
      catch (error) { showToast(error instanceof Error ? error.message : 'Could not leave the room cleanly.'); }
    }
    setRoom(null);
    setLocalPlayerId(null);
    navigate('/');
  }

  async function handleResetRoom() {
    if (!currentRoom) return;
    await mutateRoom(() => resetRoomApi(currentRoom.code), 'Room reset. Players can ready up again.');
    navigate(`/room/${currentRoom.code}/lobby`);
  }

  async function handlePlayAgain() {
    if (!currentRoom) return;
    try {
      const restarted = await replayMatchApi(currentRoom.code);
      setRoom(restarted);
      navigate(`/room/${currentRoom.code}/live`);
    } catch (error) { showToast(error instanceof Error ? error.message : 'Could not restart the match.'); }
  }

  async function handleReturnLobby() {
    if (!currentRoom) return;
    await mutateRoom(() => resetRoomApi(currentRoom.code), 'Returned to the lobby.');
    navigate(`/room/${currentRoom.code}/lobby`);
  }

  const isRoomRoute = path.startsWith('/room/');
  const validRoom = Boolean(route && currentRoom && currentRoom.code === route.code);
  const isReadyForRoute = Boolean(currentRoom && route && (
    (route.page === 'lobby' && currentRoom.status === 'lobby') ||
    (route.page === 'live' && currentRoom.status === 'playing') ||
    (route.page === 'results' && (currentRoom.status === 'results' || currentRoom.status === 'finished'))
  ));

  return (
    <>
      {!isRoomRoute && <LandingPage onCreate={openCreate} onJoin={openJoin} connection={backendConnection} />}

      {isRoomRoute && loadingRoom && <div className="loading-screen"><span className="loading-orbit" /><b>Opening your game room…</b></div>}
      {isRoomRoute && validRoom && route && currentRoom && <div className={`game-app-shell ${route.page === 'live' ? 'game-app-shell--live' : ''}`}>
        <RoomHeader code={currentRoom.code} connection={backendConnection} onLeave={() => setConfirm('leave')} onReset={() => setConfirm('reset')} onCopy={() => void handleCopyRoomCode()} />
        {isReadyForRoute && route.page === 'lobby' && <LobbyPage
          room={currentRoom}
          localPlayerId={localPlayerId ?? ''}
          onStart={() => void handleStart()}
          onToast={showToast}
          onReady={(ready) => void mutateRoom(() => setReadyApi(currentRoom.code, ready))}
          onRoundCount={(count) => void mutateRoom(() => setRoundCountApi(currentRoom.code, count))}
          onAddBot={() => void mutateRoom(() => addBotsApi(currentRoom.code, 1), 'Bot added to the room!')}
          onRemoveBot={(playerId) => void mutateRoom(() => removeBotApi(currentRoom.code, playerId))}
          onCharacterChange={(characterId) => void mutateRoom(() => setCharacterApi(currentRoom.code, characterId))}
        />}
        {isReadyForRoute && route.page === 'live' && <LiveGamePage
          room={currentRoom}
          localPlayerId={localPlayerId ?? ''}
          socket={backendConnection.socketClient}
          onSendMessage={handleSendMessage}
          onChooseCategory={handleChooseCategory}
          onFinishTurn={handleFinishTurn}
          onAdvanceTurn={handleAdvanceTurn}
          onLeave={() => setConfirm('leave')}
        />}
        {isReadyForRoute && route.page === 'results' && <LiveResultsPage
          room={currentRoom}
          localPlayerId={localPlayerId ?? ''}
          onPlayAgain={() => void handlePlayAgain()}
          onLobby={() => void handleReturnLobby()}
          onHome={() => void handleGoHome()}
        />}
        {!isReadyForRoute && !loadingRoom && <div className="room-page-content page-wrap"><div className="empty-state route-state-error"><span className="eyebrow">STAGE NOT READY</span><h2>This part of the game isn’t ready yet.</h2><p>The room is currently in a different stage. Jump back to the latest step to continue.</p><button className="btn btn--primary" onClick={() => navigate(`/room/${currentRoom.code}/${currentRoom.status === 'lobby' ? 'lobby' : currentRoom.status === 'playing' ? 'live' : 'results'}`)}>Return to the live game</button></div></div>}
      </div>}

      {isRoomRoute && !validRoom && !loadingRoom && <div className="not-found-screen"><BrandLogo /><div className="not-found-icon"><Icon name="search" size={30} /></div><span className="eyebrow">ROOM NOT FOUND</span><h1>That room has <span>left the stage.</span></h1><p>This room code may be incorrect, expired, or you may need to join again with the code.</p><div><button className="btn btn--primary" onClick={() => navigate('/')}>Back to home</button><button className="btn btn--quiet" onClick={openJoin}>Join another room</button></div></div>}

      {modal === 'create' && <Modal title="Create your room" description="Play with friends or add bots solo. Each performer picks their act theme on their own turn!" onClose={() => setModal(null)}><form className="modal-form" onSubmit={handleCreateRoom}><label className="field-label" htmlFor="create-name">Your name</label><input id="create-name" className="field-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} minLength={2} maxLength={18} autoFocus placeholder="e.g. Alex" /><small className="field-hint">2–18 characters. No account needed.</small><span className="field-label field-label--spaced">How many rounds?</span><div className="segmented-control"><button type="button" className={roundCount === 3 ? 'selected' : ''} onClick={() => setRoundCount(3)}>3 rounds</button><button type="button" className={roundCount === 5 ? 'selected' : ''} onClick={() => setRoundCount(5)}>5 rounds</button></div>{formError && <div className="form-error" role="alert">{formError}</div>}<button className="btn btn--primary btn--large modal-submit" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create room'} <Icon name="arrow-right" size={16} /></button></form></Modal>}

      {modal === 'join' && <Modal title="Join a room" description="Enter the six-character code your host shared with you." onClose={() => setModal(null)}><form className="modal-form" onSubmit={handleJoinRoom}><label className="field-label" htmlFor="join-name">Your name</label><input id="join-name" className="field-input" value={joinName} onChange={(event) => setJoinName(event.target.value)} minLength={2} maxLength={18} autoFocus placeholder="e.g. Sam" /><label className="field-label field-label--spaced" htmlFor="join-code">Six-character room code</label><input id="join-code" className="field-input room-code-input" value={joinCode} onChange={(event) => setJoinCode(normalizeRoomCode(event.target.value))} maxLength={6} placeholder="ABC123" autoComplete="off" />{formError && <div className="form-error" role="alert">{formError}</div>}<button className="btn btn--primary btn--large modal-submit" type="submit" disabled={busy}>{busy ? 'Joining…' : 'Join room'} <Icon name="arrow-right" size={16} /></button></form></Modal>}

      {confirm && <Modal title={confirm === 'leave' ? 'Leave this room?' : 'Reset this room?'} description={confirm === 'leave' ? 'You will leave the live game. The host can close the room for everyone.' : 'This returns everyone to the lobby and clears the current match.'} onClose={() => setConfirm(null)}><div className="confirm-actions"><button className="btn btn--quiet" onClick={() => setConfirm(null)}>Cancel</button><button className="btn btn--primary" onClick={() => { const action = confirm; setConfirm(null); if (action === 'leave') void handleGoHome(); else void handleResetRoom(); }}>{confirm === 'leave' ? 'Leave room' : 'Reset room'}</button></div></Modal>}

      <Toast message={toastMessage} onClose={() => setToastMessage('')} />
    </>
  );
}
