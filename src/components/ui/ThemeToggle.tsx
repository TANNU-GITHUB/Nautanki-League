import type { ThemeMode } from '../../hooks/useTheme';
import Icon from './Icon';

export default function ThemeToggle({
  theme,
  onToggle,
  className = '',
}: {
  theme: ThemeMode;
  onToggle: () => void;
  className?: string;
}) {
  const isLight = theme === 'light';
  const nextLabel = isLight ? 'Switch to dark mode' : 'Switch to light mode';

  return (
    <button
      type="button"
      className={`theme-toggle ${isLight ? 'is-light' : ''} ${className}`.trim()}
      onClick={onToggle}
      aria-label={nextLabel}
      aria-pressed={isLight}
      title={nextLabel}
    >
      <span className="theme-toggle-track" aria-hidden="true">
        <span className="theme-toggle-thumb">
          <Icon name={isLight ? 'sun' : 'moon'} size={13} strokeWidth={2.2} />
        </span>
      </span>
      <span className="theme-toggle-label">{isLight ? 'Light' : 'Dark'}</span>
    </button>
  );
}
