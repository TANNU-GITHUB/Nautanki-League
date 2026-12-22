import CharacterPreview3D from './CharacterPreview3D';
import { CHARACTERS } from '../../data/characters';
export { CHARACTERS } from '../../data/characters';

export type CharacterAction = 'idle' | 'wave' | 'dance' | 'jump' | 'cheer';

/** Real FBX character preview used in the lobby; no CSS robot stand-ins. */
export default function Character3D({
  characterId,
  action = 'idle',
  size = 'large',
  onClick,
  selected = false,
  label,
}: {
  characterId: string;
  action?: CharacterAction;
  size?: 'tiny' | 'small' | 'large' | 'hero';
  onClick?: () => void;
  selected?: boolean;
  label?: string;
}) {
  const character = CHARACTERS.find((item) => item.id === characterId) ?? CHARACTERS[0];
  return (
    <button
      type="button"
      className={`character-pick character-size--${size} ${selected ? 'is-selected' : ''}`}
      onClick={onClick}
      disabled={!onClick}
      aria-label={label ?? `${character.name} character`}
      title={label ?? character.name}
    >
      <CharacterPreview3D characterId={character.id} actionName={action} className="character-pick-preview" />
      {label && <span className="character-name-label">{label}</span>}
    </button>
  );
}
