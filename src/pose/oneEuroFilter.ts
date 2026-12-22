import type { Vec3Tuple } from '../types/pose';

function smoothingAlpha(cutoffHz: number, dtSeconds: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(cutoffHz, 1e-4));
  return 1 / (1 + tau / Math.max(dtSeconds, 1e-4));
}

/**
 * One-Euro adaptive low-pass filter (Casiez et al.):
 * steady at rest to prevent pose micro-jitter, responsive during fast gestures.
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private initialized = false;
  private xPrev = 0;
  private dxPrev = 0;
  private tPrevMs = 0;

  constructor(minCutoff = 1.6, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset(value = 0) {
    this.initialized = false;
    this.xPrev = value;
    this.dxPrev = 0;
    this.tPrevMs = 0;
  }

  filter(value: number, timestampMs: number): number {
    if (!Number.isFinite(value)) return this.xPrev;
    if (!this.initialized) {
      this.initialized = true;
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevMs = timestampMs;
      return value;
    }

    const dt = Math.max(1 / 120, Math.min(0.25, (timestampMs - this.tPrevMs) / 1000));
    this.tPrevMs = timestampMs;

    const dx = (value - this.xPrev) / dt;
    const alphaD = smoothingAlpha(this.dCutoff, dt);
    const dxSmooth = alphaD * dx + (1 - alphaD) * this.dxPrev;
    this.dxPrev = dxSmooth;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxSmooth);
    const alpha = smoothingAlpha(cutoff, dt);
    const next = alpha * value + (1 - alpha) * this.xPrev;
    this.xPrev = next;
    return next;
  }
}

export class Vec3OneEuroFilter {
  private readonly fx: OneEuroFilter;
  private readonly fy: OneEuroFilter;
  private readonly fz: OneEuroFilter;
  private readonly normalizeOutput: boolean;

  constructor(minCutoff = 1.8, beta = 0.14, dCutoff = 1.0, normalizeOutput = true) {
    this.fx = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fz = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.normalizeOutput = normalizeOutput;
  }

  reset(v?: Vec3Tuple) {
    this.fx.reset(v?.[0] ?? 0);
    this.fy.reset(v?.[1] ?? 0);
    this.fz.reset(v?.[2] ?? 0);
  }

  filter(v: Vec3Tuple, timestampMs: number): Vec3Tuple {
    const x = this.fx.filter(v[0], timestampMs);
    const y = this.fy.filter(v[1], timestampMs);
    const z = this.fz.filter(v[2], timestampMs);
    if (!this.normalizeOutput) return [x, y, z];
    const len = Math.hypot(x, y, z);
    if (len < 1e-5) return v;
    return [x / len, y / len, z / len];
  }
}
