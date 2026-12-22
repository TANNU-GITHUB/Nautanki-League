import Icon from '../ui/Icon';
import BackendStatus from '../ui/BackendStatus';
import type { BackendConnection } from '../../hooks/useBackendConnection';

export default function RoomHeader({ code, connection, onLeave, onReset, onCopy }: { code: string; connection: BackendConnection; onLeave: () => void; onReset: () => void; onCopy: () => void }) {
  return (
    <header className="room-topbar">
      <a className="brand brand--compact" href="/" aria-label="Nautanki League home">
        <span className="brand-mark"><Icon name="sparkles" size={17} /></span>
        <span>Nautanki <span>League</span></span>
      </a>
      <div className="room-topbar-right">
        <BackendStatus connection={connection} />
        <span className="demo-pill"><span className="live-dot" /> LIVE ROOM</span>
        <button className="room-code-mini" onClick={onCopy} title="Copy room code">{code} <Icon name="copy" size={13} /></button>
        <button className="text-button subtle" onClick={onReset}>Reset room</button>
        <button className="text-button leave-button" onClick={onLeave}><Icon name="door" size={15} /> Leave</button>
      </div>
    </header>
  );
}
