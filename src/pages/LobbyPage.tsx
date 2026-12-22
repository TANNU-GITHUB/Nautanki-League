import { useState, type CSSProperties } from 'react';
import type { Player, Room } from '../types/game';
import Character3D, { CHARACTERS, type CharacterAction } from '../components/characters/Character3D';
import CharacterGallery3D from '../components/characters/CharacterGallery3D';
import Icon from '../components/ui/Icon';
import { MAX_ROOM_PLAYERS } from '../constants/game';

export default function LobbyPage({
  room,
  localPlayerId,
  onStart,
  onToast,
  onReady,
  onRoundCount,
  onAddBot,
  onRemoveBot,
  onCharacterChange,
}: {
  room: Room;
  localPlayerId: string;
  onStart: () => void;
  onToast: (message: string) => void;
  onReady: (ready: boolean) => void;
  onRoundCount: (count: 3 | 5) => void;
  onAddBot: () => void;
  onRemoveBot: (playerId: string) => void;
  onCharacterChange: (characterId: string) => void;
}) {
  const localPlayer = room.players.find((player) => player.id === localPlayerId);
  const isHost = localPlayer?.isHost ?? false;
  const isInProgress = room.status === 'playing';
  const visiblePlayers = room.players.slice(0, MAX_ROOM_PLAYERS);
  const realPlayers = visiblePlayers.filter((player) => !player.isDemo);
  const readyRealCount = realPlayers.filter((player) => player.isReady && player.isConnected).length;
  const totalReadyCount = visiblePlayers.filter((player) => player.isReady && player.isConnected).length;
  const canAddBot = isHost && !isInProgress && visiblePlayers.length < MAX_ROOM_PLAYERS;
  const canStart = isHost && !isInProgress && realPlayers.length >= 1 && readyRealCount >= 1 && totalReadyCount >= 2 && totalReadyCount <= MAX_ROOM_PLAYERS;
  const [inviteCopied, setInviteCopied] = useState(false);
  const [myAction, setMyAction] = useState<CharacterAction>('idle');

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(room.code);
      setInviteCopied(true);
      onToast('Room code copied');
      window.setTimeout(() => setInviteCopied(false), 1700);
    } catch {
      onToast(`Room code: ${room.code}`);
    }
  }

  function triggerAction(action: CharacterAction) {
    setMyAction(action);
    window.setTimeout(() => setMyAction('idle'), 1600);
  }

  function handlePlayerControl(player: Player) {
    if (player.id === localPlayerId) onReady(!player.isReady);
    
  }

  return (
    <div className="game-lobby page-wrap">
      <div className="lobby-topline-new">
        <div><span className="lobby-breadcrumb">PLAY / <b>LOBBY</b></span><h1>{isInProgress ? 'The game is on.' : 'Your crew is here.'}</h1><p>{isInProgress ? 'Jump back into the current round.' : 'Pick your little avatar. Get everyone ready. Then let the chaos happen.'}</p></div>
        <div className={`lobby-state-pill ${isInProgress ? 'is-live' : ''}`}><i />{isInProgress ? 'MATCH LIVE' : 'WAITING FOR PLAYERS'}</div>
      </div>

      <div className="lobby-game-layout">
        <section className="lobby-main-column">
          <div className="lobby-world-stage">
            <div className="stage-world-sun" /><span className="stage-cloud stage-cloud--a" /><span className="stage-cloud stage-cloud--b" />
            <div className="stage-title-tag"><span>✦ FRIENDS’ HANGOUT</span><b>{visiblePlayers.length} / {MAX_ROOM_PLAYERS} IN THE ROOM</b></div>
            <div className="stage-characters" style={{ '--players-count': visiblePlayers.length } as CSSProperties}>
              {visiblePlayers.map((player, index) => (
                <div className={`stage-player stage-player--${index + 1} ${player.id === localPlayerId ? 'is-you' : ''}`} key={player.id}>
                  <Character3D
                    characterId={player.characterId || CHARACTERS[index % CHARACTERS.length]!.id}
                    size="large"
                    action={player.id === localPlayerId ? myAction : player.isReady ? 'idle' : 'wave'}
                    selected={player.id === localPlayerId}
                    onClick={player.id === localPlayerId ? () => triggerAction('wave') : undefined}
                  />
                  <div className="stage-player-name"><b>{player.displayName}{player.id === localPlayerId ? ' (you)' : ''}</b><span>{player.isDemo ? 'BOT FRIEND' : player.isHost ? 'HOST' : 'PLAYER'}</span></div>
                  <span className={`stage-player-status ${player.isReady && player.isConnected ? 'is-ready' : ''}`}>{!player.isConnected ? 'OFFLINE' : player.isReady ? 'READY' : 'NOT READY'}</span>
                </div>
              ))}
              {visiblePlayers.length < 2 && <div className="stage-empty-message"><span>＋</span><b>Invite friends or add a bot</b><small>Share the room code or tap Add Bot in the sidebar.</small></div>}
            </div>
            <div className="stage-ground" /><div className="stage-ground-front" />
            <div className="stage-bottom-caption"><span>✳</span> {localPlayer?.displayName ?? 'Player'}, tap your character to wave hello.</div>
          </div>

          <div className="character-customizer character-customizer--3d">
            <div className="customizer-heading"><div><span>PLAYER SETUP / 3D AVATAR</span><b>Choose your character</b></div><small>Pick one of the 8 supplied 3D models · Build v3</small></div>
            <div className="character-picker-gallery-area">
              <div className="character-picker-instruction">
                <span>SELECT YOUR CONTESTANT</span>
                <b>{CHARACTERS.find((character) => character.id === localPlayer?.characterId)?.name ?? 'Beach'} selected</b>
              </div>
              <CharacterGallery3D
                selectedId={localPlayer?.characterId ?? CHARACTERS[0].id}
                onSelect={onCharacterChange}
              />
            </div>
            <div className="emote-row"><span>MAKE SOME NOISE</span><button onClick={() => triggerAction('wave')}>👋 Wave</button><button onClick={() => triggerAction('dance')}>🪩 Dance</button><button onClick={() => triggerAction('jump')}>⬆ Jump</button><button onClick={() => triggerAction('cheer')}>🎉 Cheer</button></div>
          </div>
        </section>

        <aside className="lobby-side-column">
          <section className="lobby-invite-card">
            <span className="lobby-card-label">ROOM CODE</span><div className="invite-code-line"><strong>{room.code}</strong><button onClick={() => void copyCode()} aria-label="Copy room code"><Icon name={inviteCopied ? 'check' : 'copy'} size={16} /></button></div>
            <p>Send this code to your friends. They can join from any device.</p><button className="invite-share-button" onClick={() => void copyCode()}>{inviteCopied ? 'Copied!' : 'Copy invite code'} <span>↗</span></button>
          </section>

          <section className="lobby-side-card lineup-card">
            <div className="side-card-heading"><div><span>THE CREW</span><b>Players <i>{visiblePlayers.length}/{MAX_ROOM_PLAYERS}</i></b></div><strong>{totalReadyCount}/{visiblePlayers.length} ready</strong></div>
            <div className="compact-player-list">{visiblePlayers.map((player) => <div className="compact-player" key={player.id}><span className="compact-player-dot" style={{ background: player.avatarColor }} /><div><b>{player.displayName}{player.id === localPlayerId ? ' · you' : ''}</b><small>{player.isDemo ? 'AI Bot' : player.isHost ? 'Host' : 'Guest player'}</small></div><span className={`compact-ready ${player.isReady && player.isConnected ? 'is-ready' : ''}`}>{!player.isConnected ? 'OFF' : player.isReady ? 'READY' : 'WAITING'}</span>{player.id === localPlayerId && !isInProgress && <button className="compact-ready-button" onClick={() => handlePlayerControl(player)}>{player.isReady ? 'Undo' : 'Ready'}</button>}{player.isDemo && isHost && !isInProgress && <button className="compact-bot-remove" onClick={() => onRemoveBot(player.id)} aria-label={`Remove ${player.displayName}`}>×</button>}</div>)}</div>
            {canAddBot && <button type="button" className="lobby-add-bot-button" onClick={onAddBot}>+ Add bot player</button>}
            {!isInProgress && <p className="lobby-player-rule">1–4 real players · add bots anytime to play solo or fill seats</p>}
          </section>

          <section className="lobby-side-card settings-card-new">
            <div className="side-card-heading"><div><span>GAME SETTINGS</span><b>{isInProgress ? 'In progress' : 'Set the pace'}</b></div><span className="host-only-tag">HOST</span></div>
            <div className="round-picker-label">NUMBER OF ROUNDS</div><div className="round-picker-new"><button disabled={!isHost || isInProgress} className={room.roundCount === 3 ? 'is-active' : ''} onClick={() => onRoundCount(3)}>3 rounds</button><button disabled={!isHost || isInProgress} className={room.roundCount === 5 ? 'is-active' : ''} onClick={() => onRoundCount(5)}>5 rounds</button></div>
            <div className="settings-summary-new"><span>Theme</span><b>Chosen each turn</b></div>
            <div className="settings-summary-new"><span>Game mode</span><b>Charades + Skribbl <i /></b></div>
          </section>

          <section className="lobby-start-card"><div className="start-card-top"><span>✦ READY TO PLAY?</span><b>{totalReadyCount} READY</b></div><h2>{isInProgress ? 'Your live stage is waiting.' : 'Let the silliness begin.'}</h2><p>{isInProgress ? 'Return to your live stage.' : canStart ? 'Ready! Each player picks their act theme on their own turn.' : `Need at least 2 players ready (invite friends or add a bot). ${totalReadyCount} ready right now.`}</p><button className="start-game-button" disabled={!canStart} onClick={onStart}>{isInProgress ? 'Resume game' : 'Start the game'} <span>↗</span></button>{!isHost && <small>Only the host can start the game.</small>}</section>
        </aside>
      </div>
      <div className="lobby-footer-new"><span>✳</span> Invite friends or play solo with bots. Dumb Charades + Skribbl clues combined!</div>
    </div>
  );
}
