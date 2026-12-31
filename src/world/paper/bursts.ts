import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { hash2 } from '../noise';
import { cranePose, FLOCK, type CranePose } from './cranes';
import type { Waking } from './Flowers';
import type { Mask, PaintMap } from './PaintMap';
import type { Flower, PaperLayout } from './PaperLayout';
import { KIND, PIGMENTS } from './pigments';

/** 1/s the colour comes up under a vine or a crane: they are gone in a moment. */
const RATE = 16;
const VINES = 21;
const PETALS = 72;

/** A shoot of colour running over the land from a lily, leafing as it goes. */
interface Vine {
  x: number;
  z: number;
  heading: number;
  curl: number;
  /** s it has run, or -1 (free). */
  t: number;
  leaf: number;
  side: number;
  pigment: number;
}

/** A poppy's petal in the air, on its way to the land it will colour. */
export interface FallingPetal {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** s in the air so far, and until it lands (0: free). */
  t: number;
  dur: number;
  /** m of land it colours. */
  r: number;
  pigment: number;
}

/** Where a falling petal is: thrown up and out, then sinking slowly to its place. */
export function petalAt(p: FallingPetal, o: { x: number; y: number; z: number }): void {
  const u = clamp(p.t / p.dur, 0, 1);
  const out = 1 - (1 - u) * (1 - u);
  o.x = lerp(p.x0, p.x1, out);
  o.z = lerp(p.z0, p.z1, out);
  o.y = lerp(p.y0, p.y1, u * u) + 46 * 4 * u * (1 - u) * (1 - u);
}

/** The lotus's mark seen from above: a bloom of eight broad petals. */
const bloomMask =
  (turn: number): Mask =>
  (u, a) => {
    const edge = 0.7 + 0.3 * Math.sqrt(Math.abs(Math.cos((a + turn) * 4)));
    return 1 - smoothstep(edge - 0.09, edge, u);
  };

/** The sunflower's: a disc with rays that narrow as they reach out. */
const raysMask = (turn: number): Mask => {
  const n = Config.paper.rays;
  return (u, a) => {
    const v = ((a + turn) / (Math.PI * 2)) * n;
    const w = 1 - Math.abs((v - Math.floor(v)) * 2 - 1);
    const t = 0.16 + 0.52 * u;
    return Math.max(1 - smoothstep(0.36, 0.42, u), smoothstep(t, t + 0.2, w));
  };
};

/** The cornflower's: rings, as on a pond, with bare paper between them. */
const ripplesMask: Mask = (u) =>
  u < 0.2 ? 1 : smoothstep(0.3, 0.56, 0.5 + 0.5 * Math.cos((u / 0.265) * Math.PI * 2));

/** m a flower's running front reaches (the ring of light goes with it), and s it takes. */
export function frontOf(pigment: number): { reach: number; time: number } {
  const K = Config.paper;
  if (pigment === KIND.lotus) return { reach: K.wave, time: K.waveTime };
  if (pigment === KIND.sunflower) return { reach: K.rayReach, time: K.waveTime * 1.2 };
  if (pigment === KIND.cornflower) return { reach: K.rippleReach, time: K.waveTime * 1.4 };
  return { reach: K.core, time: K.waveTime * 0.6 };
}

/**
 * What a flower does as it bursts (pure). Each of the six kinds leaves its own mark on the
 * land, so the next one is never the last one again, and a flight's picture can be read from
 * above: the lotus one great bloom; the lily vines that seek the valleys, leafing as they run;
 * the poppy a storm of petals, each a blot where it comes down; the bellflower's cranes wind
 * outward, painting a spiral under their wings; the sunflower throws rays; the cornflower rings.
 */
export class Bursts {
  readonly petals: readonly FallingPetal[];
  private readonly vines: Vine[];
  private readonly pose: CranePose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, wing: 0 };

  /** `splash`: a vine's head throws up a drop here now (to be seen by, not to paint). */
  constructor(
    private readonly L: PaperLayout,
    private readonly paint: PaintMap,
    private readonly splash: (x: number, y: number, z: number, h: number, pigment: number) => void,
  ) {
    this.petals = Array.from({ length: PETALS }, () => ({
      x0: 0,
      y0: 0,
      z0: 0,
      x1: 0,
      y1: 0,
      z1: 0,
      t: 0,
      dur: 0,
      r: 0,
      pigment: 0,
    }));
    this.vines = Array.from({ length: VINES }, () => ({
      x: 0,
      z: 0,
      heading: 0,
      curl: 0,
      t: -1,
      leaf: 0,
      side: 1,
      pigment: 0,
    }));
  }

  /** The flower bursts: its colour starts out over the land. */
  start(f: Flower): void {
    const K = Config.paper;
    const rgb = PIGMENTS[f.pigment].rgb;
    const { reach, time } = frontOf(f.pigment);
    let mask: Mask | null = null;
    if (f.pigment === KIND.lotus) mask = bloomMask(f.yaw);
    else if (f.pigment === KIND.sunflower) mask = raysMask(f.yaw);
    else if (f.pigment === KIND.cornflower) mask = ripplesMask;
    this.paint.spread(f.x, f.z, reach, time, Math.min(K.waveBand, reach * 0.2), rgb, mask);
    if (f.pigment === KIND.lily) this.shoot(f);
    if (f.pigment === KIND.poppy) this.shed(f);
  }

  private shoot(f: Flower): void {
    const n = Config.paper.vines;
    for (let k = 0; k < n; k++) {
      const v = this.vines.find((w) => w.t < 0);
      if (!v) return;
      const h = hash2(f.i * 5 + k, f.j * 3 + 71, this.L.seed + 60);
      v.heading = f.yaw + ((k + h * 0.5) / n) * Math.PI * 2;
      v.x = f.x + Math.sin(v.heading) * Config.paper.core * 0.5;
      v.z = f.z + Math.cos(v.heading) * Config.paper.core * 0.5;
      v.curl = h * 6.28;
      v.t = 0;
      v.leaf = 0.5 + h * 0.3;
      v.side = k % 2 ? 1 : -1;
      v.pigment = f.pigment;
    }
  }

  private shed(f: Flower): void {
    const K = Config.paper;
    let left = K.fallPetals;
    for (const p of this.petals) {
      if (left <= 0) return;
      if (p.dur > 0) continue;
      const k = left--;
      const h = hash2(f.i * 7 + k, f.j * 13 + 5, this.L.seed + 61);
      // A sunflower head's spacing: scattered, yet never two on one spot.
      const a = f.yaw + k * 2.39996;
      const r = K.core * 0.8 + (K.fallReach - K.core * 0.8) * Math.sqrt(k / K.fallPetals);
      p.x0 = f.x;
      p.y0 = f.heart + 4;
      p.z0 = f.z;
      p.x1 = f.x + Math.sin(a) * r;
      p.z1 = f.z + Math.cos(a) * r;
      p.y1 = Math.max(this.L.height(p.x1, p.z1), 0);
      p.t = 0;
      // The near ones come down first, so the colour still runs outward.
      p.dur = 2.4 + (r / K.fallReach) * 2.6 + h * 0.9;
      p.r = K.fallBlot * (0.7 + 0.6 * h);
      p.pigment = f.pigment;
    }
  }

  step(dt: number, awake: readonly Waking[]): void {
    const K = Config.paper;
    for (const v of this.vines) if (v.t >= 0) this.run(v, dt);
    for (const p of this.petals) {
      if (p.dur <= 0) continue;
      p.t += dt;
      if (p.t < p.dur) continue;
      p.dur = 0;
      this.paint.spread(p.x1, p.z1, p.r, 0.8, p.r * 0.5, PIGMENTS[p.pigment].rgb);
    }
    for (const w of awake) {
      if (w.f.pigment !== KIND.bellflower || w.since < 0 || w.since > K.spiralTime + 1) continue;
      for (let k = 0; k < FLOCK; k++) {
        cranePose(this.L, w.f, k, w.since, this.pose);
        const r = K.spiralWidth * smoothstep(0.5, 1.6, w.since);
        this.stroke(this.pose.x, this.pose.z, r, w.f.pigment, dt);
      }
    }
  }

  private stroke(x: number, z: number, r: number, pigment: number, dt: number): void {
    if (r > 4) this.paint.brush(x, z, r, PIGMENTS[pigment].rgb, RATE, dt, RATE);
  }

  private run(v: Vine, dt: number): void {
    const K = Config.paper;
    v.t += dt;
    const u = v.t / K.vineTime;
    if (u >= 1) {
      v.t = -1;
      return;
    }
    // Toward the lower side, as water would, and a slow curl of its own.
    const L = this.L;
    const rx = Math.cos(v.heading);
    const rz = -Math.sin(v.heading);
    const ax = v.x + Math.sin(v.heading) * 34;
    const az = v.z + Math.cos(v.heading) * 34;
    const lean = L.height(ax - rx * 30, az - rz * 30) - L.height(ax + rx * 30, az + rz * 30);
    v.heading += (clamp(lean * 0.06, -0.7, 0.7) + 0.75 * Math.sin(v.t * 2.3 + v.curl)) * dt;
    const sp = K.vineSpeed * (1 - 0.6 * u);
    v.x += Math.sin(v.heading) * sp * dt;
    v.z += Math.cos(v.heading) * sp * dt;
    this.stroke(v.x, v.z, K.vineWidth * (1 - 0.45 * u), v.pigment, dt);
    v.leaf -= dt;
    if (v.leaf > 0) return;
    v.leaf = 0.42 + 0.3 * u;
    v.side = -v.side;
    const off = K.vineLeaf * 1.15;
    const h = v.heading;
    this.paint.spread(
      v.x + Math.cos(h) * off * v.side,
      v.z - Math.sin(h) * off * v.side,
      K.vineLeaf * (1.15 - 0.5 * u),
      0.9,
      K.vineLeaf * 0.5,
      PIGMENTS[v.pigment].rgb,
    );
    this.splash(v.x, Math.max(L.height(v.x, v.z), 0) + 2, v.z, h, v.pigment);
  }

  /** A fresh sheet: nothing running, nothing in the air. */
  clear(): void {
    for (const v of this.vines) v.t = -1;
    for (const p of this.petals) p.dur = 0;
  }
}
