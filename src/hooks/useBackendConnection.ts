import { useEffect, useMemo, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

export type ServiceStatus = 'checking' | 'connected' | 'degraded' | 'offline';
export type SocketStatus = 'connecting' | 'connected' | 'offline';
export type BackendConnection = {
  api: ServiceStatus;
  socket: SocketStatus;
  socketClient: Socket;
};

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/+$/, '');
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

function isHealthResponse(value: unknown): value is { status: string; database: string } {
  return typeof value === 'object' && value !== null && 'status' in value && 'database' in value
    && typeof value.status === 'string' && typeof value.database === 'string';
}

export function useBackendConnection(): BackendConnection {
  const socketClient = useMemo(() => io(SOCKET_URL, { autoConnect: false }), []);
  const [connection, setConnection] = useState<{ api: ServiceStatus; socket: SocketStatus }>({ api: 'checking', socket: 'connecting' });

  useEffect(() => {
    let active = true;
    let healthRequest: AbortController | undefined;
    async function checkHealth() {
      healthRequest?.abort(); healthRequest = new AbortController();
      try {
        const response = await fetch(`${API_URL}/health`, { signal: healthRequest.signal });
        const body: unknown = await response.json();
        if (!isHealthResponse(body)) throw new Error('The backend returned an invalid health response.');
        if (!active) return;
        setConnection((current) => ({ ...current, api: response.ok && body.status === 'ok' && body.database === 'connected' ? 'connected' : response.status === 503 && body.status === 'degraded' ? 'degraded' : 'offline' }));
      } catch (error) {
        if (healthRequest?.signal.aborted || !active) return;
        console.error('[backend] Health check failed:', error);
        setConnection((current) => ({ ...current, api: 'offline' }));
      }
    }

    const onConnect = () => setConnection((current) => ({ ...current, socket: 'connected' }));
    const onDisconnect = () => setConnection((current) => ({ ...current, socket: 'offline' }));
    const onConnectError = (error: Error) => {
      console.error('[backend] Socket.IO connection failed:', error.message);
      setConnection((current) => ({ ...current, socket: 'offline' }));
    };
    socketClient.on('connect', onConnect);
    socketClient.on('disconnect', onDisconnect);
    socketClient.on('connect_error', onConnectError);
    socketClient.connect();
    void checkHealth();
    const healthInterval = window.setInterval(() => void checkHealth(), 15_000);

    return () => {
      active = false; healthRequest?.abort(); window.clearInterval(healthInterval);
      socketClient.off('connect', onConnect); socketClient.off('disconnect', onDisconnect); socketClient.off('connect_error', onConnectError);
      socketClient.disconnect();
    };
  }, [socketClient]);

  return { ...connection, socketClient };
}
