import type { GameCategory } from '../types/game';

/** Maximum number of real or bot players supported in one live room. */
export const MAX_ROOM_PLAYERS = 4;

export const GAME_CATEGORIES: Array<{ id: GameCategory; label: string; emoji: string; description: string }> = [
  { id: 'mix', label: 'Mix', emoji: '🎲', description: 'Everything shuffled together' },
  { id: 'bollywood', label: 'Bollywood Movies', emoji: '🎬', description: 'Iconic Hindi films & scenes' },
  { id: 'songs', label: 'Songs', emoji: '🎵', description: 'Act out famous tracks' },
  { id: 'actor', label: 'Actor', emoji: '🎭', description: 'Famous actors & stars' },
  { id: 'word', label: 'Word', emoji: '⚡', description: 'Classic charades words' },
];

export function getCategoryLabel(category?: GameCategory): string {
  return GAME_CATEGORIES.find((item) => item.id === (category ?? 'mix'))?.label ?? 'Mix';
}
