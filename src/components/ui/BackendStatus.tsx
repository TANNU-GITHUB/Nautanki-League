import type { BackendConnection } from '../../hooks/useBackendConnection';

const apiLabels = {
  checking: 'API checking',
  connected: 'API connected',
  degraded: 'API database offline',
  offline: 'API offline',
} as const;

const socketLabels = {
  connecting: 'Socket connecting',
  connected: 'Socket connected',
  offline: 'Socket offline',
} as const;

export default function BackendStatus({ connection }: { connection: BackendConnection }) {
  return (
    <div
      className="backend-status"
      aria-label={`${apiLabels[connection.api]}; ${socketLabels[connection.socket]}`}
      title={`${apiLabels[connection.api]}; ${socketLabels[connection.socket]}`}
      role="status"
    >
      <span className="backend-status-item">
        <i className={`connection-indicator ${connection.api === 'connected' ? 'connection-indicator--online' : ''}`} />
        API
      </span>
      <span className="backend-status-item">
        <i className={`connection-indicator ${connection.socket === 'connected' ? 'connection-indicator--online' : ''}`} />
        Socket
      </span>
    </div>
  );
}
