import type { Player } from '../../types/game';

export default function PlayerAvatar({ player, size = 'md' }: { player: Player; size?: 'sm' | 'md' | 'lg' }) {
  const initials = player.displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return <span className={`player-avatar player-avatar--${size}`} style={{ background: player.avatarColor }}>{initials || 'CQ'}</span>;
}
