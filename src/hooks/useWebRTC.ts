import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { Player } from '../types/game';
import { createPoseStore, parsePoseFrame, serializePoseFrame, type LivePoseFrame, type PoseStore } from '../types/pose';

type SignalPayload = { fromPlayerId: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
type RoomUpdatePayload = { code?: string };

const STUN_URL = import.meta.env.VITE_STUN_URL || 'stun:stun.l.google.com:19302';
const iceServers: RTCIceServer[] = [{ urls: STUN_URL }];
if (import.meta.env.VITE_TURN_URL && import.meta.env.VITE_TURN_USERNAME && import.meta.env.VITE_TURN_CREDENTIAL) {
  iceServers.push({
    urls: import.meta.env.VITE_TURN_URL,
    username: import.meta.env.VITE_TURN_USERNAME,
    credential: import.meta.env.VITE_TURN_CREDENTIAL,
  });
}

/** Mesh WebRTC video/audio + low-latency 3D pose DataChannel for 2–4 player rooms. */
export function useWebRTC(
  roomCode: string,
  players: Player[],
  localPlayerId: string,
  socket: Socket,
  localStream: MediaStream | null,
  mediaSettled = true,
) {
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const poseChannelsRef = useRef<Map<string, RTCDataChannel>>(new Map());
  const playersRef = useRef(players);
  const localStreamRef = useRef<MediaStream | null>(localStream);
  const mediaSettledRef = useRef(mediaSettled);
  const roomWatchReadyRef = useRef(false);
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const pendingOffersRef = useRef<Map<string, SignalPayload>>(new Map());
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const poseStore = useMemo<PoseStore>(() => createPoseStore(), []);

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    mediaSettledRef.current = mediaSettled;
  }, [mediaSettled]);

  const playerIdsKey = players
    .filter((player) => !player.isDemo && player.id !== localPlayerId)
    .map((player) => player.id)
    .sort()
    .join('|');

  const attachPoseChannel = useCallback(
    (peerId: string, channel: RTCDataChannel) => {
      poseChannelsRef.current.set(peerId, channel);
      channel.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const frame = parsePoseFrame(event.data);
        if (frame) poseStore.set(peerId, frame);
      };
      channel.onclose = () => {
        if (poseChannelsRef.current.get(peerId) === channel) {
          poseChannelsRef.current.delete(peerId);
        }
        poseStore.clear(peerId);
      };
      channel.onerror = () => {
        if (poseChannelsRef.current.get(peerId) === channel) {
          poseChannelsRef.current.delete(peerId);
        }
      };
    },
    [poseStore],
  );

  const createPeer = useCallback(
    (peerId: string, isInitiator: boolean) => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const peer = new RTCPeerConnection({ iceServers });
      const stream = localStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      } else if (isInitiator) {
        peer.addTransceiver('video', { direction: 'recvonly' });
        peer.addTransceiver('audio', { direction: 'recvonly' });
      }

      if (isInitiator) {
        const channel = peer.createDataChannel('pose', { ordered: false, maxRetransmits: 0 });
        attachPoseChannel(peerId, channel);
      } else {
        peer.ondatachannel = (event) => {
          if (event.channel.label === 'pose') {
            attachPoseChannel(peerId, event.channel);
          }
        };
      }

      peer.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('rtc:ice-candidate', { roomCode, targetPlayerId: peerId, candidate: event.candidate.toJSON() });
        }
      };
      peer.ontrack = (event) => {
        const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
        setRemoteStreams((current) => ({ ...current, [peerId]: remoteStream }));
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed' || peer.connectionState === 'closed') {
          peer.close();
          peersRef.current.delete(peerId);
          poseChannelsRef.current.delete(peerId);
          pendingCandidatesRef.current.delete(peerId);
          poseStore.clear(peerId);
          setRemoteStreams((current) => {
            const next = { ...current };
            delete next[peerId];
            return next;
          });
        }
      };
      peersRef.current.set(peerId, peer);
      return peer;
    },
    [attachPoseChannel, poseStore, roomCode, socket],
  );

  const flushCandidates = useCallback(async (peerId: string, peer: RTCPeerConnection) => {
    const candidates = pendingCandidatesRef.current.get(peerId) ?? [];
    pendingCandidatesRef.current.delete(peerId);
    for (const candidate of candidates) {
      try {
        await peer.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        /* Ignore stale ICE candidates. */
      }
    }
  }, []);

  const answerOffer = useCallback(
    async (payload: SignalPayload) => {
      if (!payload.fromPlayerId || !payload.description) return;
      if (!localStreamRef.current && !mediaSettledRef.current) {
        pendingOffersRef.current.set(payload.fromPlayerId, payload);
        return;
      }
      const peer = createPeer(payload.fromPlayerId, false);
      try {
        await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
        await flushCandidates(payload.fromPlayerId, peer);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        socket.emit('rtc:answer', { roomCode, targetPlayerId: payload.fromPlayerId, description: answer });
      } catch (error) {
        console.warn('[webrtc] Could not answer offer:', error);
      }
    },
    [createPeer, flushCandidates, roomCode, socket],
  );

  const startOffers = useCallback(async () => {
    if ((!localStreamRef.current && !mediaSettledRef.current) || !roomWatchReadyRef.current || !socket.connected || !localPlayerId) return;
    const others = playersRef.current.filter((player) => !player.isDemo && player.id !== localPlayerId);
    for (const other of others) {
      // A deterministic initiator avoids both browsers offering at the same time.
      if (localPlayerId.localeCompare(other.id) >= 0 || peersRef.current.has(other.id)) continue;
      const peer = createPeer(other.id, true);
      try {
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        socket.emit('rtc:offer', { roomCode, targetPlayerId: other.id, description: offer });
      } catch (error) {
        console.warn('[webrtc] Could not create offer:', error);
      }
    }
  }, [createPeer, localPlayerId, roomCode, socket]);

  const sendPoseFrame = useCallback((frame: LivePoseFrame) => {
    if (poseChannelsRef.current.size === 0) return;
    let serialized: string | null = null;
    poseChannelsRef.current.forEach((channel) => {
      if (channel.readyState !== 'open' || channel.bufferedAmount > 16_384) return;
      if (serialized === null) serialized = serializePoseFrame(frame);
      try {
        channel.send(serialized);
      } catch {
        // Ignore transient send errors while channel is closing.
      }
    });
  }, []);

  useEffect(() => {
    const peers = peersRef.current;
    const poseChannels = poseChannelsRef.current;
    const pendingCandidates = pendingCandidatesRef.current;
    const pendingOffers = pendingOffersRef.current;

    const onOffer = (payload: SignalPayload) => {
      void answerOffer(payload);
    };
    const onAnswer = async (payload: SignalPayload) => {
      if (!payload.fromPlayerId || !payload.description) return;
      const peer = peers.get(payload.fromPlayerId);
      if (!peer) return;
      try {
        await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
        await flushCandidates(payload.fromPlayerId, peer);
      } catch (error) {
        console.warn('[webrtc] Could not set remote answer:', error);
      }
    };
    const onCandidate = async (payload: SignalPayload) => {
      if (!payload.fromPlayerId || !payload.candidate) return;
      const peer = peers.get(payload.fromPlayerId);
      if (!peer || !peer.remoteDescription) {
        const queue = pendingCandidates.get(payload.fromPlayerId) ?? [];
        queue.push(payload.candidate);
        pendingCandidates.set(payload.fromPlayerId, queue);
        return;
      }
      try {
        await peer.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        /* Ignore stale candidates. */
      }
    };
    const onRoomUpdated = (payload: RoomUpdatePayload) => {
      if (payload?.code !== roomCode) return;
      roomWatchReadyRef.current = true;
      void startOffers();
    };
    const onDisconnect = () => {
      roomWatchReadyRef.current = false;
      poseChannels.forEach((ch) => ch.close());
      poseChannels.clear();
      peers.forEach((peer) => peer.close());
      peers.clear();
      pendingCandidates.clear();
      pendingOffers.clear();
      poseStore.clear();
      setRemoteStreams({});
    };

    socket.on('rtc:offer', onOffer);
    socket.on('rtc:answer', onAnswer);
    socket.on('rtc:ice-candidate', onCandidate);
    socket.on('room:updated', onRoomUpdated);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('rtc:offer', onOffer);
      socket.off('rtc:answer', onAnswer);
      socket.off('rtc:ice-candidate', onCandidate);
      socket.off('room:updated', onRoomUpdated);
      socket.off('disconnect', onDisconnect);
      poseChannels.forEach((ch) => ch.close());
      poseChannels.clear();
      peers.forEach((peer) => peer.close());
      peers.clear();
      pendingCandidates.clear();
      pendingOffers.clear();
      poseStore.clear();
      setRemoteStreams({});
    };
  }, [answerOffer, flushCandidates, poseStore, roomCode, socket, startOffers]);

  useEffect(() => {
    if (!localStream && !mediaSettled) return;
    pendingOffersRef.current.forEach((offer) => {
      void answerOffer(offer);
    });
    pendingOffersRef.current.clear();
    void startOffers();
  }, [answerOffer, localStream, mediaSettled, playerIdsKey, startOffers]);

  return { remoteStreams, poseStore, sendPoseFrame };
}
