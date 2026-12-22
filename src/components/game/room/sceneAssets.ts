import { CHARACTER_MODEL_PATHS } from '../../../data/characters';

export { CHARACTER_MODEL_PATHS };

export const ROOM_MODEL_PATHS = {
  carpet: '/models/living-room/Carpet_Round.fbx',
  couch: '/models/living-room/Couch_Small1.fbx',
  table: '/models/living-room/Table_RoundSmall2.fbx',
  plant: '/models/living-room/Houseplant_2.fbx',
} as const;

// All sizes are in metres so people and furniture share one scale.
export const CHARACTER_HEIGHT = 1.72;
export const SIT_HIP_HEIGHT = 0.57;
export const SIT_Z = -0.04; // hips, relative to the chair centre
export const STAND_Z = 0.62; // standing spot in front of the chair

// Armchairs form an arc behind the table so every face is visible to the camera.
export const PLAYER_SEATS = [-95, -32, 32, 95].map((degrees) => {
  const angle = (degrees * Math.PI) / 180;
  return { x: 2.2 * Math.sin(angle), z: -2.2 * Math.cos(angle), rotation: -angle };
});

export type PlayerSeat = (typeof PLAYER_SEATS)[number];
