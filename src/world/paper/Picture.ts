import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import { TILE } from '../orbit/noiseTile';
import type { Flower, PaperLayout } from './PaperLayout';
import type { Framing } from './framing';
import type { PaintMap } from './PaintMap';
import { KIND, PIGMENTS } from './pigments';
import { LandRoles } from './roles';

/** px: the sheet, and the painting on it. */
const W = 900;
const H = 1000;
const SIDE = 800;
const X0 = (W - SIDE) / 2;
const Y0 = 50;
/** ms of work at a time, so the bird behind the card keeps gliding. */
const SLICE = 7;

/**
 * Lets the frames through, and says how long (ms) to work before the next pause: longer where
 * they are slow anyway, or a weak device would wait half a minute for its picture.
 */
const breathe = async (): Promise<number> => {
  const t = performance.now();
  await new Promise((r) => setTimeout(r));
  return Math.min(60, Math.max(SLICE, (performance.now() - t) * 0.5));
};
const css = (c: readonly number[], a = 1): string =>
  `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;

export interface Flown {
  readonly L: PaperLayout;
  readonly paint: PaintMap;
  /** The paper's own blotches (RGBA, TILE a side): the washes keep the edges they had. */
  readonly fibre: Uint8Array;
  /** x, z pairs of the bird's way, `n` of them. */
  readonly trail: readonly number[];
  readonly n: number;
  readonly flowers: readonly Flower[];
}

/**
 * The picture a flight leaves: the valley from straight above, painted just as far as the bird
 * painted it, on a sheet with a margin and the folds it was carried home in. Drawn on a canvas a
 * few ms at a time and handed over as an image, so a player can keep it (a long press) as any
 * other picture.
 */
export async function drawPicture(v: Flown, f: Framing, title: string): Promise<string> {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fbf6ea';
  g.fillRect(0, 0, W, H);
  const land = await foldLand(v, f);
  await wash(g, v, f, land);
  g.save();
  g.beginPath();
  g.rect(X0, Y0, SIDE, SIDE);
  g.clip();
  g.translate(X0 + SIDE / 2, Y0 + SIDE / 2);
  const s = SIDE / f.span;
  // World x, z to px from the middle: right is (-cos up, sin up), up is (sin up, cos up).
  const cu = Math.cos(f.up);
  const su = Math.sin(f.up);
  const px = (x: number, z: number): [number, number] => [
    (-(x - f.x) * cu + (z - f.z) * su) * s,
    -((x - f.x) * su + (z - f.z) * cu) * s,
  ];
  things(g, v, f, px, s);
  way(g, v, px);
  for (const w of v.flowers) {
    const [x, y] = px(w.x, w.z);
    if (Math.abs(x) < SIDE * 0.56 && Math.abs(y) < SIDE * 0.56)
      flowerMark(g, x, y, Math.max(17, 34 * s), w);
  }
  g.restore();
  folds(g);
  caption(g, title);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
  if (!blob) throw new Error('no picture');
  return URL.createObjectURL(blob);
}

/** The folded land flat on a canvas: each facet's brightness, place in the palette and white. */
async function foldLand(v: Flown, f: Framing): Promise<Uint8ClampedArray> {
  const c = document.createElement('canvas');
  c.width = c.height = SIDE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const G = Config.paper.fold;
  const s = SIDE / f.span;
  const cu = Math.cos(f.up);
  const su = Math.sin(f.up);
  // Straight from metres to px, once, instead of for every corner.
  g.setTransform(
    -cu * s,
    -su * s,
    su * s,
    -cu * s,
    SIDE / 2 + (f.x * cu - f.z * su) * s,
    SIDE / 2 + (f.x * su + f.z * cu) * s,
  );
  const R = new LandRoles(v.L);
  const t = v.L.tri;
  const reach = f.span * 0.72;
  const n = Math.ceil(reach / G);
  const ci = Math.round(f.x / G);
  const cj = Math.round(f.z / G);
  // The light falls from the picture's top left.
  const lx = su * 0.5 + cu * 0.5;
  const lz = cu * 0.5 - su * 0.5;
  let t0 = performance.now();
  let slice = SLICE;
  for (let j = cj - n; j <= cj + n; j++) {
    for (let i = ci - n; i <= ci + n; i++) {
      const dx = i * G - f.x;
      const dz = j * G - f.z;
      const a = Math.abs(-dx * cu + dz * su);
      const b = Math.abs(dx * su + dz * cu);
      if (Math.max(a, b) > f.span / 2 + G * 2) continue;
      for (let k = 0; k < 2; k++) {
        v.L.facet(i, j, k);
        const ax = t[3] - t[0];
        const ay = t[4] - t[1];
        const az = t[5] - t[2];
        const bx = t[6] - t[0];
        const by = t[7] - t[1];
        const bz = t[8] - t[2];
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const l = Math.hypot(nx, ny, nz) * Math.sign(ny || 1);
        const y = (t[1] + t[4] + t[7]) / 3;
        R.read(i, j, k, Math.abs(ny / l), y);
        const slope = (nx * lx + nz * lz) / l;
        // Water lies flat, a little darker than the sheet.
        const lit = y < 0 ? 0.42 : clamp(0.62 + slope * 0.75 + (R.bright - 0.9) * 0.5, 0, 1);
        const col = `rgb(${Math.round(lit * 255)},${Math.round((y < 0 ? 0.05 : R.hue) * 255)},${Math.round((y < 0 ? 0.3 : R.white) * 255)})`;
        g.fillStyle = col;
        g.strokeStyle = col;
        g.lineWidth = 0.7 / s;
        g.beginPath();
        g.moveTo(t[0], t[2]);
        g.lineTo(t[3], t[5]);
        g.lineTo(t[6], t[8]);
        g.closePath();
        g.fill();
        g.stroke();
      }
    }
    if (performance.now() - t0 > slice) {
      slice = await breathe();
      t0 = performance.now();
    }
  }
  return g.getImageData(0, 0, SIDE, SIDE).data;
}

/** The colours, soaked in where they fell: the shader's own reckoning (`paint.ts`), on paper. */
async function wash(
  g: CanvasRenderingContext2D,
  v: Flown,
  f: Framing,
  land: Uint8ClampedArray,
): Promise<void> {
  const out = g.createImageData(SIDE, SIDE);
  const D = out.data;
  const p = new Float32Array(4);
  const m = f.span / SIDE;
  const cu = Math.cos(f.up);
  const su = Math.sin(f.up);
  const N = PIGMENTS.length;
  const T = v.fibre;
  const tex = (x: number, z: number, ch: number): number => {
    const u = x * TILE;
    const w = z * TILE;
    const i = Math.floor(u);
    const j = Math.floor(w);
    const at = (a: number, b: number): number =>
      T[((b & (TILE - 1)) * TILE + (a & (TILE - 1))) * 4 + ch] / 255;
    const fu = u - i;
    const fw = w - j;
    return (
      (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fw) +
      (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fw
    );
  };
  let t0 = performance.now();
  let slice = SLICE;
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const r = (x + 0.5 - SIDE / 2) * m;
      const u = (SIDE / 2 - y - 0.5) * m;
      const wx = f.x - r * cu + u * su;
      const wz = f.z + r * su + u * cu;
      const o = (y * SIDE + x) * 4;
      const lit = land[o] / 255;
      const hue = land[o + 1] / 255;
      const white = land[o + 2] / 255;
      // Bare: white paper, its folds only just seen.
      const bare = 0.9 + lit * 0.13;
      let cr = Math.min(1, 0.985 * bare);
      let cg = Math.min(1, 0.965 * bare);
      let cb = Math.min(1, 0.92 * bare);
      v.paint.sample(wx, wz, p);
      const a = p[3];
      if (a > 0.02) {
        const n0 = tex(wx * 0.0105, wz * 0.0105, 0) * 0.62;
        const n1 = tex(wx * 0.043 + 0.37, wz * 0.043 + 0.37, 2) * 0.38;
        const w = a + (n0 + n1 - 0.5) * 3.4 * a * (1 - a);
        const wet = smoothstep(0.36, 0.47, w);
        if (wet > 0) {
          const tide = wet * (1 - smoothstep(0.47, 0.74, w));
          const k1 = clamp(hue * 4, 0, 1);
          const k2 = clamp(hue * 4 - 1, 0, 1);
          const k3 = clamp(hue * 2 - 1, 0, 1);
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let sum = 0;
          for (let k = 0; k < N; k++) {
            const P = PIGMENTS[k];
            const dr = p[0] / a - P.rgb[0];
            const dg = p[1] / a - P.rgb[1];
            const db = p[2] / a - P.rgb[2];
            const e = Math.exp(-16 * (dr * dr + dg * dg + db * db));
            const q = P.palette;
            const c0 = (1 - k1) * (1 - k2) * (1 - k3) * e;
            const c1 = k1 * (1 - k2) * (1 - k3) * e;
            const c2 = k2 * (1 - k3) * e;
            const c3 = k3 * e;
            sr += q[0][0] * c0 + q[1][0] * c1 + q[2][0] * c2 + q[3][0] * c3;
            sg += q[0][1] * c0 + q[1][1] * c1 + q[2][1] * c2 + q[3][1] * c3;
            sb += q[0][2] * c0 + q[1][2] * c1 + q[2][2] * c2 + q[3][2] * c3;
            sum += e;
          }
          const wh = white * 0.7;
          const sh = (0.86 + lit * 0.24) * (1 - tide * 0.14) * (0.96 + n0 * 0.13);
          cr += (Math.min(1, (sr / sum + (1 - sr / sum) * wh) * sh) - cr) * wet;
          cg += (Math.min(1, (sg / sum + (1 - sg / sum) * wh) * sh) - cg) * wet;
          cb += (Math.min(1, (sb / sum + (1 - sb / sum) * wh) * sh) - cb) * wet;
        }
      }
      D[o] = cr * 255;
      D[o + 1] = cg * 255;
      D[o + 2] = cb * 255;
      D[o + 3] = 255;
    }
    if (performance.now() - t0 > slice) {
      slice = await breathe();
      t0 = performance.now();
    }
  }
  g.putImageData(out, X0, Y0);
}

type Px = (x: number, z: number) => [number, number];

/** What the colour woke: the woods as little folded trees, the villages' roofs. */
function things(g: CanvasRenderingContext2D, v: Flown, f: Framing, px: Px, s: number): void {
  const p = new Float32Array(4);
  const step = Math.max(24, 7 / s);
  const n = Math.ceil((f.span * 0.72) / step);
  const i0 = Math.round(f.x / step);
  const j0 = Math.round(f.z / step);
  const near = (x: number, z: number): number => {
    v.paint.sample(x, z, p);
    if (p[3] < 0.6) return -1;
    let best = 0;
    let bd = Infinity;
    PIGMENTS.forEach((P, k) => {
      const d = P.rgb.reduce((a, c, ch) => a + (c - p[ch] / p[3]) ** 2, 0);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    return best;
  };
  const inside = (x: number, y: number): boolean =>
    Math.abs(x) < SIDE / 2 + 8 && Math.abs(y) < SIDE / 2 + 8;
  const size = clamp(9 * s, 3.4, 8);
  for (let j = j0 - n; j <= j0 + n; j++)
    for (let i = i0 - n; i <= i0 + n; i++) {
      // Off the lattice, as trees stand.
      const x = (i + 0.7 * Math.sin(i * 12.9 + j * 78.2)) * step;
      const z = (j + 0.7 * Math.sin(i * 39.3 + j * 11.1)) * step;
      const [a, b] = px(x, z);
      if (!inside(a, b)) continue;
      const k = near(x, z);
      if (k < 0 || v.L.grove(x, z) < 0.35) continue;
      const c = PIGMENTS[k].palette[2];
      g.fillStyle = css(c.map((t) => t * 0.92));
      g.beginPath();
      g.moveTo(a, b - size * 1.5);
      g.lineTo(a + size * 0.62, b);
      g.lineTo(a, b);
      g.fill();
      g.fillStyle = css(c.map((t) => t * 0.7));
      g.beginPath();
      g.moveTo(a, b - size * 1.5);
      g.lineTo(a - size * 0.62, b);
      g.lineTo(a, b);
      g.fill();
    }
  const C = Config.paper.villageCell;
  const m = Math.ceil((f.span * 0.72) / C) + 1;
  const vi = Math.round(f.x / C);
  const vj = Math.round(f.z / C);
  const r = clamp(8 * s, 3.6, 8);
  for (let j = vj - m; j <= vj + m; j++)
    for (let i = vi - m; i <= vi + m; i++)
      for (const h of v.L.village(i, j)?.houses ?? []) {
        const [a, b] = px(h.x, h.z);
        if (!inside(a, b)) continue;
        const k = near(h.x, h.z);
        if (k < 0) continue;
        g.fillStyle = '#fffaf0';
        g.fillRect(a - r * 0.8, b - r * 0.2, r * 1.6, r);
        g.fillStyle = css(PIGMENTS[k].palette[3].map((t) => t * 0.9));
        g.beginPath();
        g.moveTo(a - r * 1.05, b - r * 0.1);
        g.lineTo(a, b - r);
        g.lineTo(a + r * 1.05, b - r * 0.1);
        g.fill();
      }
}

/** The bird's way: a fine stitched line, a dot where it began, the bird where it rests. */
function way(g: CanvasRenderingContext2D, v: Flown, px: Px): void {
  if (v.n < 2) return;
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  for (let k = 0; k < v.n; k++) g.lineTo(...px(v.trail[k * 2], v.trail[k * 2 + 1]));
  g.strokeStyle = 'rgba(255,252,244,0.55)';
  g.lineWidth = 4.5;
  g.stroke();
  g.setLineDash([7, 7]);
  g.strokeStyle = 'rgba(62,50,88,0.72)';
  g.lineWidth = 2;
  g.stroke();
  g.setLineDash([]);
  const [x0, y0] = px(v.trail[0], v.trail[1]);
  g.fillStyle = '#3e3258';
  g.beginPath();
  g.arc(x0, y0, 4.5, 0, 7);
  g.fill();
  const e = v.n - 1;
  const b = Math.max(0, e - 3);
  const [x1, y1] = px(v.trail[e * 2], v.trail[e * 2 + 1]);
  const [xb, yb] = px(v.trail[b * 2], v.trail[b * 2 + 1]);
  g.save();
  g.translate(x1, y1);
  g.rotate(Math.atan2(x1 - xb, yb - y1));
  g.fillStyle = '#fffdf6';
  g.strokeStyle = '#3e3258';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, -9);
  g.quadraticCurveTo(3, -6, 4, -3);
  g.quadraticCurveTo(15, -10, 30, 5);
  g.quadraticCurveTo(15, 0, 4, 5);
  g.lineTo(5, 13);
  g.lineTo(0, 9);
  g.lineTo(-5, 13);
  g.lineTo(-4, 5);
  g.quadraticCurveTo(-15, 0, -30, 5);
  g.quadraticCurveTo(-15, -10, -4, -3);
  g.quadraticCurveTo(-3, -6, 0, -9);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

/** Petals round, and how wide and how blunt each is, by kind (`KIND`). */
const LOOK = [
  { n: 8, wide: 0.3, blunt: 0.62, inner: 0.62 },
  { n: 6, wide: 0.2, blunt: 0.4, inner: 0 },
  { n: 4, wide: 0.62, blunt: 0.85, inner: 0 },
  { n: 7, wide: 0.24, blunt: 0.55, inner: 0.6 },
  { n: 16, wide: 0.12, blunt: 0.5, inner: 0 },
  { n: 10, wide: 0.2, blunt: 0.95, inner: 0.55 },
];

function flowerMark(g: CanvasRenderingContext2D, x: number, y: number, r: number, f: Flower): void {
  const K = LOOK[f.pigment];
  const c = PIGMENTS[f.pigment].rgb;
  const petals = (R: number, turn: number, light: number): void => {
    for (let k = 0; k < K.n; k++) {
      g.save();
      g.rotate(f.yaw + turn + (k / K.n) * Math.PI * 2);
      g.fillStyle = css(c.map((v) => Math.min(1, v * light)));
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(R * K.wide * 0.6, -R * 0.3, R * K.wide * 1.5, -R * K.blunt, 0, -R);
      g.bezierCurveTo(-R * K.wide * 1.5, -R * K.blunt, -R * K.wide * 0.6, -R * 0.3, 0, 0);
      g.fill();
      g.strokeStyle = 'rgba(255,250,240,0.85)';
      g.lineWidth = 1.2;
      g.stroke();
      g.restore();
    }
  };
  g.save();
  g.translate(x, y);
  g.shadowColor = 'rgba(62,50,88,0.45)';
  g.shadowBlur = 7;
  g.shadowOffsetY = 2;
  petals(r, 0, 0.92);
  g.shadowColor = 'transparent';
  if (K.inner > 0) petals(r * K.inner, Math.PI / K.n, 1.12);
  g.fillStyle = f.pigment === KIND.sunflower ? '#8a4a2a' : '#fff3c4';
  g.beginPath();
  g.arc(0, 0, r * (f.pigment === KIND.sunflower ? 0.34 : 0.16), 0, 7);
  g.fill();
  g.restore();
}

/** The folds it was carried home in: two each way, a shade on one side and light on the other. */
function folds(g: CanvasRenderingContext2D): void {
  const line = (across: boolean, at: number): void => {
    const w = 26;
    const q = across
      ? g.createLinearGradient(0, at - w, 0, at + w)
      : g.createLinearGradient(at - w, 0, at + w, 0);
    q.addColorStop(0, 'rgba(70,52,92,0)');
    q.addColorStop(0.49, 'rgba(70,52,92,0.13)');
    q.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    q.addColorStop(0.54, 'rgba(255,255,255,0.16)');
    q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q;
    if (across) g.fillRect(0, at - w, W, w * 2);
    else g.fillRect(at - w, 0, w * 2, H);
  };
  line(false, W / 3);
  line(false, (W * 2) / 3);
  line(true, H / 3);
  line(true, (H * 2) / 3);
}

function caption(g: CanvasRenderingContext2D, title: string): void {
  const y = Y0 + SIDE + (H - Y0 - SIDE) / 2 + 4;
  g.fillStyle = '#4a3d66';
  g.textBaseline = 'middle';
  g.font = "italic 46px Georgia, 'Palatino Linotype', serif";
  g.textAlign = 'left';
  g.fillText(title, X0 + 4, y);
  g.font = "italic 28px Georgia, 'Palatino Linotype', serif";
  g.textAlign = 'right';
  g.globalAlpha = 0.7;
  g.fillText('Driftwing', W - X0 - 4, y + 4);
  g.globalAlpha = 1;
}
