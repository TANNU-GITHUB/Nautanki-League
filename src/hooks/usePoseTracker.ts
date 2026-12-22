import { useEffect, useRef, useState } from 'react';
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { getVisionModels } from '../pose/mediapipeRuntime';
import { PoseExtractor } from '../pose/poseExtractor';
import { NEUTRAL_POSE_FRAME, type LivePoseFrame } from '../types/pose';

export type PoseTrackerStatus = 'idle' | 'loading' | 'tracking' | 'paused' | 'error';

type Options = {
  stream: MediaStream | null;
  enabled: boolean;
  cameraEnabled: boolean;
  onPoseFrame: (frame: LivePoseFrame) => void;
};

export function usePoseTracker({ stream, enabled, cameraEnabled, onPoseFrame }: Options) {
  const [runtimeStatus, setRuntimeStatus] = useState<'loading' | 'tracking' | 'error'>('loading');
  const [personDetected, setPersonDetected] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const onPoseFrameRef = useRef(onPoseFrame);
  const extractorRef = useRef<PoseExtractor | null>(null);

  useEffect(() => {
    onPoseFrameRef.current = onPoseFrame;
  }, [onPoseFrame]);

  useEffect(() => {
    if (!enabled || !stream || !cameraEnabled) {
      extractorRef.current?.reset();
      onPoseFrameRef.current({ ...NEUTRAL_POSE_FRAME, ts: performance.now(), active: false });
      return;
    }

    let cancelled = true;
    cancelled = false;
    let rafId = 0;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream;

    const extractor = extractorRef.current ?? new PoseExtractor();
    extractorRef.current = extractor;
    extractor.reset();

    let lastInferenceMs = 0;
    let lastPoseTs = 0;
    let lastHandTs = 0;
    let frameIndex = 0;
    let lastHandResult: HandLandmarkerResult | null = null;
    let lastActiveSent = false;

    async function start() {
      setRuntimeStatus('loading');
      setErrorMessage('');
      setPersonDetected(false);
      try {
        await video.play().catch(() => undefined);
        const models = await getVisionModels();
        if (cancelled) return;
        setRuntimeStatus('tracking');

        const tick = () => {
          if (cancelled) return;
          rafId = window.requestAnimationFrame(tick);

          const now = performance.now();
          if (now - lastInferenceMs < 32) return; // ~30 fps cap
          if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0 || video.paused) return;

          lastInferenceMs = now;
          const poseTs = Math.max(lastPoseTs + 1, Math.round(now));
          lastPoseTs = poseTs;

          try {
            const poseResult = models.poseLandmarker.detectForVideo(video, poseTs);
            frameIndex += 1;
            if (models.handLandmarker && frameIndex % 2 === 1) {
              const handTs = Math.max(lastHandTs + 1, poseTs);
              lastHandTs = handTs;
              lastHandResult = models.handLandmarker.detectForVideo(video, handTs);
            }

            const poseFrame = extractor.extract(poseResult, lastHandResult, now);
            if (poseFrame.active !== lastActiveSent) {
              lastActiveSent = poseFrame.active;
              setPersonDetected(poseFrame.active);
            }
            onPoseFrameRef.current(poseFrame);
          } catch (err) {
            console.warn('[pose] Inference frame skipped:', err);
          }
        };

        rafId = window.requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        setRuntimeStatus('error');
        setErrorMessage(err instanceof Error ? err.message : 'Motion tracker could not start.');
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      video.pause();
      video.srcObject = null;
      onPoseFrameRef.current({ ...NEUTRAL_POSE_FRAME, ts: performance.now(), active: false });
    };
  }, [cameraEnabled, enabled, stream]);

  const status: PoseTrackerStatus = !enabled
    ? 'idle'
    : !cameraEnabled
      ? 'paused'
      : !stream
        ? 'idle'
        : runtimeStatus;

  return { status, personDetected: Boolean(enabled && cameraEnabled && stream && personDetected), errorMessage };
}
