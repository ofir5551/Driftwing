import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import { createNoise2D, hash2, type Noise2D } from '../noise';
import type { PaperLayout } from './PaperLayout';

/**
 * What each facet of the folded land is painted as (pure), so that the land and the picture a
 * flight leaves agree: its place in the pigment's palette, the share left white and how bright.
 */
export class LandRoles {
  hue = 0;
  white = 0;
  bright = 1;
  private readonly patch: Noise2D;

  constructor(private readonly L: PaperLayout) {
    this.patch = createNoise2D(L.seed + 1920);
  }

  /** Reads facet `k` of cell (ci, cj); `up` is its normal's y, `y` its mean height. */
  read(ci: number, cj: number, k: number, up: number, y: number): void {
    const L = this.L;
    const mx = (ci + 0.5) * Config.paper.fold;
    const mz = (cj + 0.5) * Config.paper.fold;
    const h1 = hash2(ci * 2 + k + 101, cj + 57, L.seed + 40);
    const h2 = hash2(ci + 211, cj * 2 + k + 9, L.seed + 41);
    // Valleys near the pigment itself, slopes toward its neighbour, the tops left white; the
    // fields round a village each their own strip of paper.
    const steep = smoothstep(0.93, 0.62, up);
    // Two kinds of meadow in broad drifts, with a sheet of the other let in here and there.
    const drift = smoothstep(-0.25, 0.35, this.patch(mx * 0.0062, mz * 0.0062) + h1 * 0.5 - 0.25);
    let hue = drift * 0.25 + steep * (0.5 - drift * 0.25) + (h2 > 0.93 ? 0.16 : 0);
    let white = Math.max(h1 * h1 * 0.34, smoothstep(78, 128, y + h2 * 14) * 0.86);
    let bright = 0.8 + h2 * 0.2 - steep * 0.06;
    if (y < 3.5) {
      white = Math.max(white, 0.42 * smoothstep(-3, 1, y));
      hue += 0.3 * smoothstep(1, -5, y);
      bright -= 0.16 * smoothstep(0, -6, y);
    }
    const v = y > 3 && y < 60 ? L.villageNear(mx, mz, 150) : null;
    if (v) {
      const f = smoothstep(150, 70, Math.hypot(v.x - mx, v.z - mz));
      if (h1 < f * 0.8) {
        hue = [0.02, 0.5, 1, 0.25][Math.floor(h2 * 4)];
        white = 0.16 + h1 * 0.2;
      }
    }
    this.hue = clamp(hue, 0, 1);
    this.white = white;
    this.bright = bright;
  }
}
