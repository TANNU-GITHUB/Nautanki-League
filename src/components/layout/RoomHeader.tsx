import BrandLogo from './BrandLogo';
import Icon from '../ui/Icon';
import ThemeToggle from '../ui/ThemeToggle';
import type { BackendConnection } from '../../hooks/useBackendConnection';
import type { ThemeMode } from '../../hooks/useTheme';

export default function RoomHeader({
  code,
  theme,
  onToggleTheme,
  onLeave,
  onReset,
  onCopy,
}: {
  code: string;
  connection?: BackendConnection;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onLeave: () => void;
  onReset: () => void;
  onCopy: () => void;
}) {
  return (
    <header className="room-topbar">
      <BrandLogo compact />
      <div className="room-topbar-right">
        <span className="demo-pill"><span className="live-dot" /> LIVE ROOM</span>
        <button className="room-code-mini" onClick={onCopy} title="Copy room code">{code} <Icon name="copy" size={13} /></button>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} className="theme-toggle--topbar" />
        <button className="text-button subtle" onClick={onReset}>Reset room</button>
        <button className="text-button leave-button" onClick={onLeave}><Icon name="door" size={15} /> Leave</button>
      </div>
    </header>
  );
}
