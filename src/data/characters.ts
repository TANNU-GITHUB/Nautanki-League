export const CHARACTERS = [
  { id: 'man-beach', name: 'Beach', group: 'MEN', color: '#eaa36f', detail: 'Relaxed beach look', model: '/models/characters/men/Beach.fbx' },
  { id: 'man-casual', name: 'Casual', group: 'MEN', color: '#6c9dc2', detail: 'Everyday casual look', model: '/models/characters/men/Casual_2.fbx' },
  { id: 'man-hoodie', name: 'Hoodie', group: 'MEN', color: '#8c7db5', detail: 'Streetwear hoodie look', model: '/models/characters/men/Casual_Hoodie.fbx' },
  { id: 'man-punk', name: 'Punk', group: 'MEN', color: '#d16f66', detail: 'Bold punk look', model: '/models/characters/men/Punk.fbx' },
  { id: 'woman-casual', name: 'Casual', group: 'WOMEN', color: '#d58b9e', detail: 'Everyday casual look', model: '/models/characters/women/Casual.fbx' },
  { id: 'woman-formal', name: 'Formal', group: 'WOMEN', color: '#9b8ab9', detail: 'Dress-up formal look', model: '/models/characters/women/Formal.fbx' },
  { id: 'woman-punk', name: 'Punk', group: 'WOMEN', color: '#d26f67', detail: 'Bold punk look', model: '/models/characters/women/Punk.fbx' },
  { id: 'woman-soldier', name: 'Soldier', group: 'WOMEN', color: '#8ca46b', detail: 'Utility soldier look', model: '/models/characters/women/Soldier.fbx' },
] as const;

export type CharacterId = (typeof CHARACTERS)[number]['id'];
export const CHARACTER_MODEL_PATHS: Record<string, string> = Object.fromEntries(
  CHARACTERS.map((character) => [character.id, character.model]),
);
