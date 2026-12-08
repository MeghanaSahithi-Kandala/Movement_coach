/**
 * Estimates camera steadiness by comparing outer border regions across frames.
 * Sampling the perimeter avoids penalizing the athlete moving in the center
 * while catching handheld shake or phone tilt.
 */
export class CameraStabilityMonitor {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private prevBorderSamples: Float32Array | null = null;
  private recentDeltas: number[] = [];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 48;
    this.canvas.height = 64;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  reset() {
    this.prevBorderSamples = null;
    this.recentDeltas = [];
  }

  sampleVideo(video: HTMLVideoElement): {
    stabilityPercent: number;
    isSteady: boolean;
    label: 'Steady' | 'Slight movement' | 'Unsteady';
  } {
    if (!this.ctx || video.readyState < 2 || video.videoWidth === 0) {
      return { stabilityPercent: 98, isSteady: true, label: 'Steady' };
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.drawImage(video, 0, 0, w, h);
    const data = this.ctx.getImageData(0, 0, w, h).data;

    // Sample outer 5px ring around the perimeter
    const borderVals: number[] = [];
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        if (x < 6 || x >= w - 6 || y < 6 || y >= h - 6) {
          const idx = (y * w + x) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          borderVals.push(lum);
        }
      }
    }

    const current = new Float32Array(borderVals);
    let delta = 0;

    if (this.prevBorderSamples && this.prevBorderSamples.length === current.length) {
      let sum = 0;
      for (let i = 0; i < current.length; i++) {
        sum += Math.abs(current[i] - this.prevBorderSamples[i]);
      }
      delta = sum / current.length;
    }

    this.prevBorderSamples = current;

    this.recentDeltas.push(delta);
    if (this.recentDeltas.length > 8) {
      this.recentDeltas.shift();
    }

    const avgDelta =
      this.recentDeltas.reduce((acc, v) => acc + v, 0) / Math.max(1, this.recentDeltas.length);

    // Map pixel luminance delta (0..28+) to 100..45% steadiness
    const normalizedShake = Math.min(1, Math.max(0, (avgDelta - 1.8) / 18));
    const stabilityPercent = Math.round(100 - normalizedShake * 55);

    if (stabilityPercent >= 86) {
      return { stabilityPercent, isSteady: true, label: 'Steady' };
    }
    if (stabilityPercent >= 70) {
      return { stabilityPercent, isSteady: false, label: 'Slight movement' };
    }
    return { stabilityPercent, isSteady: false, label: 'Unsteady' };
  }
}
