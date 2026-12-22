import type { GameCategory, LiveMessage, Room } from '../types/game';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/+$/, '');
const TOKEN_KEY = 'cringequest.guest-token.v1';

export type RoomResult = { room: Room; playerId: string };

export function getGuestToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

function saveGuestToken(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

function clearGuestToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const token = getGuestToken();
  if (authenticated && token) headers.set('X-Guest-Token', token);
  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    if (response.status === 401 && authenticated) clearGuestToken();
    const payload = body as { message?: string; error?: { message?: string } } | null;
    throw new Error(payload?.message || payload?.error?.message || `Request failed (${response.status}).`);
  }
  return body as T;
}

async function ensureGuestSession(displayName: string): Promise<void> {
  const existingToken = getGuestToken();
  if (existingToken) {
    try {
      await request<{ guestId: string }>('/api/guest-session');
      await request('/api/guest-session', { method: 'PATCH', body: JSON.stringify({ displayName }) });
      return;
    } catch {
      clearGuestToken();
    }
  }
  const session = await request<{ guestToken: string }>('/api/guest-session', {
    method: 'POST',
    body: JSON.stringify({ displayName })
  }, false);
  saveGuestToken(session.guestToken);
}

export async function createRoomApi(displayName: string, roundCount: 3 | 5, gameCategory: GameCategory = 'mix'): Promise<RoomResult> {
  await ensureGuestSession(displayName);
  return request<RoomResult>('/api/rooms', { method: 'POST', body: JSON.stringify({ roundCount, gameCategory }) });
}

export async function joinRoomApi(code: string, displayName: string): Promise<RoomResult> {
  await ensureGuestSession(displayName);
  return request<RoomResult>(`/api/rooms/${encodeURIComponent(code)}/join`, { method: 'POST', body: '{}' });
}

export function getRoomApi(code: string): Promise<RoomResult> {
  return request<RoomResult>(`/api/rooms/${encodeURIComponent(code)}`);
}

function roomPath(code: string, suffix: string) {
  return `/api/rooms/${encodeURIComponent(code)}${suffix}`;
}

export const setReadyApi = (code: string, isReady: boolean) => request<Room>(roomPath(code, '/ready'), { method: 'PATCH', body: JSON.stringify({ isReady }) });
export const setRoundCountApi = (code: string, roundCount: 3 | 5) => request<Room>(roomPath(code, '/settings'), { method: 'PATCH', body: JSON.stringify({ roundCount }) });
export const setGameCategoryApi = (code: string, gameCategory: GameCategory) => request<Room>(roomPath(code, '/settings'), { method: 'PATCH', body: JSON.stringify({ gameCategory }) });
export const addBotsApi = (code: string, count = 1) => request<Room>(roomPath(code, '/demo-players'), { method: 'POST', body: JSON.stringify({ count }) });
export const removeBotApi = (code: string, playerId: string) => request<Room>(roomPath(code, `/players/${encodeURIComponent(playerId)}`), { method: 'DELETE' });
export const setCharacterApi = (code: string, characterId: string) => request<Room>(roomPath(code, '/players/me/character'), { method: 'PATCH', body: JSON.stringify({ characterId }) });
export const startMatchApi = (code: string) => request<Room>(roomPath(code, '/start'), { method: 'POST', body: '{}' });
export const replayMatchApi = (code: string) => request<Room>(roomPath(code, '/replay'), { method: 'POST', body: '{}' });
export const resetRoomApi = (code: string) => request<Room>(roomPath(code, '/reset'), { method: 'POST', body: '{}' });
export const sendLiveMessageApi = (code: string, kind: LiveMessage['kind'], text: string) => request<Room>(roomPath(code, '/live-message'), { method: 'POST', body: JSON.stringify({ kind, text }) });
export const chooseTurnCategoryApi = (code: string, gameCategory: GameCategory, auto = false) => request<Room>(roomPath(code, '/choose-category'), { method: 'POST', body: JSON.stringify({ gameCategory, auto }) });
export const finishLiveTurnApi = (code: string, force = false) => request<Room>(roomPath(code, '/finish-turn'), { method: 'POST', body: JSON.stringify({ force }) });
export const advanceLiveTurnApi = (code: string, turnNumber: number) => request<Room>(roomPath(code, '/advance-turn'), { method: 'POST', body: JSON.stringify({ turnNumber }) });
export const leaveRoomApi = (code: string) => request<{ room?: Room; closed: boolean }>(roomPath(code, '/leave'), { method: 'DELETE' });

export function normalizeRoomCode(code: string): string {
  return code.replace(/\s/g, '').toUpperCase().slice(0, 6);
}
