import type { GameCategory } from '../types/game';

/** Maximum number of real or bot players supported in one live room. */
export const MAX_ROOM_PLAYERS = 4;

export const GAME_CATEGORIES: Array<{ id: GameCategory; label: string; emoji: string; description: string }> = [
  { id: 'mix', label: 'All Mix', emoji: '🎲', description: 'Everything shuffled together' },
  { id: 'bollywood', label: 'Bollywood', emoji: '🎬', description: 'Desi movies & iconic scenes' },
  { id: 'hollywood', label: 'Hollywood', emoji: '🎥', description: 'Global blockbusters & hits' },
  { id: 'movies', label: 'Movies', emoji: '🍿', description: 'Iconic films worldwide' },
  { id: 'songs', label: 'Songs', emoji: '🎵', description: 'Act out famous tracks' },
  { id: 'characters', label: 'Characters', emoji: '🎭', description: 'Unforgettable personas' },
  { id: 'words', label: 'Words & Acts', emoji: '⚡', description: 'Classic charades words' },
];

export function getCategoryLabel(category?: GameCategory): string {
  return GAME_CATEGORIES.find((item) => item.id === (category ?? 'mix'))?.label ?? 'All Mix';
}
