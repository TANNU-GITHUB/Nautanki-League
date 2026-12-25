import type { BackendConnection } from '../../hooks/useBackendConnection';

export default function BackendStatus({ connection }: { connection: BackendConnection }) {
  const isOnline = connection.api === 'connected' && connection.socket === 'connected';
  const isChecking = connection.api === 'checking' || connection.socket === 'connecting';
  const label = isOnline ? 'Online' : isChecking ? 'Connecting' : 'Offline';

  return (
    <div
      className="backend-status"
      aria-label={`Server status: ${label}`}
      title={label}
      role="status"
    >
      <span className="backend-status-item">
        <i className={`connection-indicator ${isOnline ? 'connection-indicator--online' : ''}`} />
        {label}
      </span>
    </div>
  );
}
