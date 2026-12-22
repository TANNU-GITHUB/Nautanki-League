import type { Player, Room } from '../types/game';
import PlayerAvatar from '../components/game/PlayerAvatar';
import Icon from '../components/ui/Icon';

export default function LiveResultsPage({ room, localPlayerId, onPlayAgain, onLobby, onHome }: {
  room: Room;
  localPlayerId: string;
  onPlayAgain: () => void;
  onLobby: () => void;
  onHome: () => void;
}) {
  const standings = [...room.players].sort((a, b) => (room.liveScores[b.id] ?? 0) - (room.liveScores[a.id] ?? 0));
  const winner = standings[0];
  const isHost = room.hostPlayerId === localPlayerId;
  return (
    <div className="room-page-content page-wrap live-results-page">
      <div className="live-results-confetti" aria-hidden="true">✦　✳　✧　✦　✳</div>
      <div className="live-results-hero">
        <div className="live-results-trophy"><Icon name="trophy" size={32} /></div>
        <span className="eyebrow">NAUTANKI LEAGUE · MATCH COMPLETE</span>
        <h1>{winner ? `${winner.displayName} takes the crown!` : 'What a game!'}</h1>
        <p>{room.turnHistory.length} live acts. {room.players.length} players. One very competitive chat.</p>
      </div>
      {winner && <section className="live-champion-card"><PlayerAvatar player={winner} size="lg" /><div><span className="eyebrow">THE GUESSING CHAMPION</span><h2>{winner.displayName}</h2><p>Closest answers across the match</p></div><strong>{room.liveScores[winner.id] ?? 0}<small>PTS</small></strong></section>}
      <section className="live-final-leaderboard">
        <div className="live-score-strip-heading"><span className="eyebrow">FINAL LEADERBOARD</span><small>AI match points</small></div>
        {standings.map((player: Player, index) => <div className="live-final-row" key={player.id}><span>{String(index + 1).padStart(2, '0')}</span><PlayerAvatar player={player} size="sm" /><b>{player.displayName}{player.isDemo ? ' · BOT' : ''}{player.id === localPlayerId ? ' · you' : ''}</b><strong>{room.liveScores[player.id] ?? 0} pts</strong></div>)}
      </section>
      <section className="live-turn-history">
        <div className="live-score-strip-heading"><span className="eyebrow">ACTING RECAP</span><small>{room.turnHistory.length} turns</small></div>
        {room.turnHistory.map((turn) => (
          <div className="live-turn-history-row" key={turn.turnNumber}>
            <span>#{turn.turnNumber}</span>
            <div>
              <b>{turn.performerName}</b>
              <small>Prompt: {turn.prompt}</small>
              {turn.winningGuess ? <small>Winning guess: “{turn.winningGuess}” — {turn.winnerName}</small> : turn.winnerName ? <small>Top guesser: {turn.winnerName} ({turn.matchScore}% match)</small> : null}
              {turn.scores && turn.scores.length > 0 && (
                <div className="live-turn-history-scores">
                  {turn.scores.map((entry) => (
                    <span key={`${turn.turnNumber}-${entry.role}-${entry.playerId}`}>
                      {entry.displayName}{entry.role === 'performer' ? ' (acting)' : ''}: +{entry.points} pts
                    </span>
                  ))}
                </div>
              )}
            </div>
            <strong>{turn.matchScore}%</strong>
          </div>
        ))}
      </section>
      <div className="live-results-actions"><button className="btn btn--quiet" onClick={onHome}><Icon name="home" size={16} /> Home</button><button className="btn btn--quiet" onClick={onLobby}>Return to lobby</button>{isHost ? <button className="btn btn--primary btn--large" onClick={onPlayAgain}><Icon name="refresh" size={16} /> Play again</button> : <span className="waiting-host">Only the host can start another match.</span>}</div>
    </div>
  );
}
