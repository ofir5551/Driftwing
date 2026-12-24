import * as THREE from 'three';
import { Config } from '../core/Config';
import type { DayCycle } from './DayCycle';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p;
  gl_Position.z = p.w * 0.9999; // pin just inside the far plane, whatever the dome radius
}`;

const frag = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uFog;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uStars;
uniform float uTime;
uniform float uMountain;
uniform vec2 uMountainDir;
uniform float uMountainBase;
uniform float uMountainFade;
uniform float uRidges;
uniform float uRidgeBase;
uniform vec3 uInk;
uniform float uAurora;
uniform float uHills;
uniform float uHillsBase;
uniform float uMesas;
uniform float uMesasBase;
uniform vec3 uMesaInk;
uniform float uSummits;
uniform float uSummitsBase;
uniform float uCumulus;
uniform float uCumulusBase;
uniform float uGiant;
uniform float uMaples;
uniform float uMaplesBase;
uniform vec3 uMapleRust;
uniform vec3 uGiantDir;
uniform vec3 uGiantPole;
uniform float uGiantSize;
uniform vec3 uSun2Dir;
uniform float uVolcanoes;
uniform float uVolcanoBase;
uniform float uDunes;
uniform float uDunesBase;
uniform float uSkyline;
uniform float uSkylineBase;
uniform vec3 uSand;
uniform float uMilky;
uniform float uStorm;
uniform float uStormBase;
uniform float uRain;
uniform float uRainbow;
uniform float uIce;
uniform float uIceBase;
uniform float uSundogs;
uniform float uBayou;
uniform float uBayouBase;
uniform float uMoon;
uniform float uMoonSize;
varying vec3 vDir;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float hash1(float x) { return fract(sin(x * 127.1 + 11.7) * 43758.5453); }

// A far swamp forest's skyline: a ragged canopy of flat-topped cypress crowns, overlapping in
// lumps, a tall old cypress standing out of it now and then, and the whole line sinking low
// where a lake opens toward the horizon. n cells of azimuth; periodic.
float treeLine(float az, float n, float seed) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.6;
    float w = 0.45 + 0.6 * hash1(id + 2.3);
    float q = abs(x - centre) / w;
    float tall = hash1(id + 5.1);
    float top = 0.42 + 0.3 * tall + step(0.94, tall) * 0.75;
    // A flat crown with drooping shoulders, its top a little ragged.
    float crown = top * (1.0 - smoothstep(0.5, 1.0, q)) * (1.0 + 0.06 * sin(x * 37.0 + id));
    // The tall ones show a bare trunk under a narrower crown.
    float trunk = step(0.94, tall) * (1.0 - step(0.08, q)) * top * 0.9;
    h = max(h, max(crown, trunk));
  }
  float open = smoothstep(-0.3, 0.5, sin(az * 3.0 + seed) + 0.6 * sin(az * 7.0 + seed * 2.0));
  return h * mix(0.22, 1.0, open);
}

// Smooth value noise over directions (the Milky Way's clouds and dust).
float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x);
  float b = mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x);
  float c = mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x);
  float e = mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0)), f.x);
  return mix(mix(a, b, f.y), mix(c, e, f.y), f.z);
}

// A ring of far dune ridges over the sand sea: n cells of azimuth, each holding one ridge (a
// long gentle back and a short steep slip face, either way round) of random height. Writes
// which face (-1 or +1, in azimuth) of the winning ridge the azimuth falls on. Periodic.
float duneRidge(float az, float n, float seed, out float side) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  side = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.6;
    float tall = 0.3 + 0.7 * hash1(id + 3.1);
    float flip = hash1(id + 8.3) < 0.5 ? -1.0 : 1.0;
    float q = (x - centre) * flip;
    float w = q < 0.0 ? 1.0 + 0.7 * hash1(id + 4.7) : 0.42;
    float v = max(1.0 - abs(q) / w, 0.0);
    v = (v * v * (3.0 - 2.0 * v) * 0.35 + v * 0.65) * tall;
    if (v > h) {
      h = v;
      side = sign(q) * flip;
    }
  }
  return h;
}

// A ring of karst peaks around the horizon: n cells of azimuth, each holding one steep-sided,
// round-topped peak of random width and a height that is usually low and now and then towers
// (so the skyline never reads as an even wall). Periodic in azimuth.
float ridge(float az, float n, float seed) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.7;
    float w = 0.25 + 0.4 * hash1(id + 7.3);
    float q = (x - centre) / w;
    float dome = sqrt(max(1.0 - q * q, 0.0));
    float tall = hash1(id + 3.1);
    h = max(h, dome * (0.2 + 0.8 * tall * tall));
  }
  return h;
}

// A ring of mesas and buttes around the horizon: n cells of azimuth, most holding one
// flat-topped table on sheer walls over a talus skirt (a narrow butte or a long mesa), some
// left empty as open desert. Periodic in azimuth.
float mesa(float az, float n, float seed) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 5.7) < 0.3) continue;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.4;
    float wide = hash1(id + 7.3);
    float w = 0.08 + 0.34 * wide * wide;
    float q = abs(x - centre) / w;
    // Narrow buttes stand taller than the long tables, so the skyline never reads as a wall.
    float top = (0.3 + 0.5 * hash1(id + 3.1)) * (1.0 + 0.7 * (1.0 - wide));
    float wall = 1.0 - smoothstep(0.75, 1.0, q);
    float skirt = 1.0 - smoothstep(0.85, 1.7 + wide, q);
    h = max(h, max(wall * top, skirt * top * 0.5));
  }
  return h;
}

// A ring of great snow peaks around the horizon: n cells of azimuth, some empty, the rest
// holding one jagged pyramid (a triangle with teeth along its ridges) of random width and a
// height that is usually modest and now and then a giant. Writes which face (-1 left, +1
// right) of the winning peak the azimuth falls on. Periodic in azimuth.
float summit(float az, float n, float seed, out float side) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  side = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 5.7) < 0.3) continue;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.5;
    float tall = hash1(id + 3.1);
    // Giants are broad, lesser peaks narrow, but every one is steeper than it is wide.
    float w = (0.3 + 0.35 * hash1(id + 7.3)) * (0.7 + 0.6 * tall);
    float q = (x - centre) / w;
    // A pyramid with concave flanks, its ridges notched with teeth and a shoulder.
    float tri = pow(max(1.0 - abs(q), 0.0), 1.35);
    float teeth = 0.08 * sin(q * 19.0 + id) + 0.05 * sin(q * 47.0 + id * 3.0);
    float shoulder = 0.18 * smoothstep(0.3, 0.6, abs(q + 0.4 * (hash1(id + 9.1) - 0.5)));
    float v = max(tri * (1.0 + teeth) + shoulder * tri, 0.0) * (0.3 + 0.7 * tall * tall);
    if (v > h) {
      h = v;
      side = sign(q);
    }
  }
  return h;
}

// Tabular bergs on a polar sea's horizon: n cells of azimuth, some holding a berg, a long
// flat top with sheer ends (rounded a touch), a few tall, most low. Writes how near (0..1)
// the azimuth is to one of its ends. Periodic in azimuth.
float tableBerg(float az, float n, float seed, out float end) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  end = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 1.9) < 0.55) continue;
    float centre = cc + 0.5 + (hash1(id + 4.2) - 0.5) * 0.6;
    float w = 0.12 + 0.3 * hash1(id + 6.1);
    float q = abs(x - centre) / w;
    if (q >= 1.0) continue;
    float v = (0.3 + 0.7 * hash1(id + 8.3)) * smoothstep(1.0, 0.94, q);
    // The top is never quite flat: a slow tilt and a snowdrift's swell.
    v *= 1.0 + 0.04 * sin(q * 5.0 + id);
    if (v > h) {
      h = v;
      end = smoothstep(0.75, 0.98, q);
    }
  }
  return h;
}

// A far Atlantic coast: n cells of azimuth, some holding a headland, a long plateau with a
// gently rolling top that rises toward its seaward end and drops there in a sheer cliff, the
// landward end falling more gently. Writes how near (0..1) the azimuth is to a cliff end and
// which way that face looks (-1 or +1, in azimuth). Periodic in azimuth.
float headland(float az, float n, float seed, out float cliff, out float side) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  cliff = 0.0;
  side = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 2.3) < 0.4) continue;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.4;
    float hw = 0.25 + 0.35 * hash1(id + 1.1);
    // Which end faces the sea (and is the sheer one).
    float dir = hash1(id + 4.7) < 0.5 ? -1.0 : 1.0;
    float q = (x - centre) / hw * dir; // -1 landward end .. +1 seaward end
    if (abs(q) >= 1.0) continue;
    float sheer = smoothstep(1.0, 0.985, q);
    float gentle = smoothstep(-1.0, -0.6, q);
    float tall = 0.4 + 0.6 * hash1(id + 7.9);
    float v = tall * (0.7 + 0.3 * (q * 0.5 + 0.5)) * sheer * gentle;
    v *= 1.0 + 0.04 * sin(q * 17.0 + id) + 0.02 * sin(q * 43.0 - id);
    if (v > h) {
      h = v;
      cliff = smoothstep(0.93, 0.995, q);
      side = dir;
    }
  }
  return h;
}

// The far towers of an empty city: n cells of azimuth, most holding one block of random width
// and height, some with a stepped crown, some with a broken, jagged top. Writes the tower's id.
// Periodic in azimuth.
float farTowers(float az, float n, float seed, out float vid) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  vid = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 2.3) < 0.25) continue;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.6;
    float w = 0.22 + 0.45 * hash1(id + 1.7);
    float q = abs(x - centre);
    if (q > w) continue;
    float tall = 0.2 + 0.8 * pow(hash1(id + 3.1), 1.6);
    float v = tall;
    if (hash1(id + 4.4) < 0.4 && q > w * 0.55) v *= 0.86;
    if (hash1(id + 5.9) < 0.35) v -= 0.14 * tall * fract((x - centre) * 4.3 + id * 0.37);
    if (v > h) {
      h = v;
      vid = id;
    }
  }
  return h;
}

// A ring of volcanoes over a salt flat: n cells of azimuth, about half holding one lone cone
// (concave flanks rising to a small flat crater rim) of random width and height, the rest
// open horizon. Writes where across its cone (-1..1) the azimuth falls and the cone's id.
// Periodic in azimuth.
float volcano(float az, float n, float seed, out float across, out float vid) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  across = 0.0;
  vid = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 5.7) < 0.42) continue;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.5;
    float tall = hash1(id + 3.1);
    // Tall cones are broad at the foot; every one is a classic stratovolcano, wider than tall
    // only at its skirt.
    float w = 0.3 + 0.35 * tall;
    float q = (x - centre) / w;
    float cone = pow(max(1.0 - abs(q), 0.0), 1.8);
    // The crater: the summit cut flat, with a shallow notch in the rim.
    cone = min(cone, 0.8) - 0.025 * (1.0 - smoothstep(0.0, 0.06, abs(q - 0.02)));
    float v = max(cone, 0.0) * (0.3 + 0.7 * tall * tall);
    if (v > h) {
      h = v;
      across = q;
      vid = id;
    }
  }
  return h;
}

// A ring of trade-wind cumulus over the sea horizon: n cells of azimuth, most holding one
// cloud (a flat base under a heap of rounded towers of different heights, their tops lumpy like
// cauliflower), some left as open sky. Writes where across its own tower (-1..1) the azimuth
// falls, so each tower can be shaded as a dome. Periodic in azimuth.
float cumulus(float az, float n, float seed, out float across) {
  float x = (az / 6.2831853 + 0.5) * n;
  float c = floor(x);
  float h = 0.0;
  across = 0.0;
  for (int k = -1; k <= 1; k++) {
    float cc = c + float(k);
    float id = mod(cc, n) + seed;
    if (hash1(id + 5.7) < 0.3) continue;
    float centre = cc + 0.5 + (hash1(id) - 0.5) * 0.5;
    float w = 0.3 + 0.4 * hash1(id + 7.3);
    float u = (x - centre) / w;
    if (abs(u) >= 1.0) continue;
    float tall = 0.35 + 0.65 * hash1(id + 3.1);
    // A low, broad heap the towers rise out of.
    float t = 0.3 * sqrt(1.0 - u * u);
    float q0 = u;
    for (int j = 0; j < 5; j++) {
      float fj = float(j);
      float cx = (hash1(id + fj * 1.7 + 0.4) - 0.5) * 1.2;
      float r = 0.22 + 0.25 * hash1(id + fj * 2.3 + 0.9);
      // The middle towers stand tallest: the cloud heaps up toward its centre.
      float hh = (0.5 + 0.5 * hash1(id + fj * 3.7 + 1.3)) * (1.0 - 0.5 * abs(cx));
      float q = (u - cx) / r;
      if (abs(q) >= 1.0) continue;
      float dome = hh * sqrt(1.0 - q * q);
      if (dome > t) {
        t = dome;
        q0 = q;
      }
    }
    // Cauliflower: small round bulges all along the top.
    t *= (1.0 + 0.07 * abs(sin(u * 23.0 + id))) * tall * (1.0 - smoothstep(0.85, 1.0, abs(u)));
    if (t > h) {
      h = t;
      across = q0;
    }
  }
  return h;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(0.0, 1.0, h), 0.55));
  col = mix(col, uBottom, smoothstep(0.0, -0.3, h));
  // Haze: melt the horizon into the fog colour so distant terrain dissolves into the sky.
  col = mix(col, uFog, exp(-abs(h) * 9.0) * 0.75);


  // A distant volcano (the city's Fuji) painted into the dome: a concave cone with a flat
  // crater, snow streaking down from the top, lit on the sun side and sunk into the haze.
  // Heights are measured from its foot (uMountainBase, which drops as the camera climbs), and
  // below the foot it dissolves into the haze instead of filling the whole sector down to the
  // nadir: from altitude the ground no longer hides that, and it showed as a flat-sided slab.
  float peak = 0.0;
  if (uMountain > 0.5) {
    vec2 dh = normalize(d.xz + 1e-5);
    float da = atan(uMountainDir.x * dh.y - uMountainDir.y * dh.x, dot(uMountainDir, dh));
    float prof = pow(max(1.0 - abs(da) / 0.55, 0.0), 1.9) * 0.24;
    prof = min(prof, 0.205);
    float hm = h - uMountainBase;
    // Only above the foot, and it fades in over a soft band rather than starting at full
    // strength: a hard start drew a flat shelf along the foot with vertical cut-offs at the
    // cone's ends. The low flanks now thin out into the mist bank instead.
    float m = smoothstep(prof + 0.0015, prof - 0.0015, hm) * smoothstep(0.0, uMountainFade, hm);
    if (m > 0.0) {
      vec2 side = normalize(-uMountainDir * 0.6 + vec2(uMountainDir.y, -uMountainDir.x) * sign(da));
      float lit = 0.82 + 0.3 * dot(side, normalize(uSunDir.xz + 1e-5)) * smoothstep(-0.1, 0.1, uSunDir.y);
      vec3 rock = mix(uTop, uFog, 0.5) * 0.8 * lit;
      float snowLine = 0.2 * (0.62 + 0.06 * sin(da * 41.0) + 0.04 * sin(da * 97.0));
      float bright = clamp(dot(uFog, vec3(0.4)) * 1.5, 0.3, 1.0);
      vec3 snow = mix(uHorizon, vec3(1.0), 0.5) * bright * lit;
      vec3 mc = mix(rock, snow, smoothstep(snowLine - 0.002, snowLine + 0.002, hm));
      mc = mix(mc, uFog, mix(0.75, 0.12, smoothstep(0.0, 0.14, hm)));
      col = mix(col, mc, m);
      peak = m;
    }
    // From altitude the plain between the world's fogged edge and the far foot isn't drawn, and
    // the sky there (skyBottom) doesn't match the fog, so the world's edge showed as a seam and
    // the foot as a straight line floating on a band. Paint it as the haze it would be, and the
    // higher the camera, the thicker the mist bank along the foot, so the mountain rises out of
    // it. Near the ground (foot at the horizon) this is all hidden behind the city.
    float lift = clamp(-uMountainBase * 25.0, 0.0, 1.0);
    float mist = max(smoothstep(0.0, -uMountainFade, hm), exp(-max(hm, 0.0) * 20.0) * 0.85 * lift);
    col = mix(col, uFog, mist);
    peak *= 1.0 - mist;
  }

  // Jade River: layers of karst hills painted round the horizon, far to near, each a deeper
  // wash of ink with mist pooled at its foot, like the receding planes of a scroll painting.
  if (uRidges > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uRidgeBase;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      // ~2-3 deg wide and up to ~4-6 deg tall: peaks, taller than they are wide.
      float amp = 0.045 + 0.02 * fi;
      float top = ridge(az + fi * 1.9, 64.0 - fi * 14.0, fi * 17.0) * amp;
      float m = smoothstep(top + 0.0015, top - 0.0015, hm);
      if (m <= 0.0) continue;
      vec3 ink = mix(uFog, uInk, 0.16 + 0.15 * fi);
      ink = mix(ink, uFog, (1.0 - smoothstep(-0.004, amp * 0.75, hm)) * 0.8);
      col = mix(col, ink, m);
      peak = max(peak, m);
    }
    // Below the foot (from altitude) the haze carries on down to the world's edge.
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // City of Gold: the Judean hills rolling away in three washes, low and long and rounded
  // (whole-number azimuth waves, so they close round the sky), paler toward the east (-x),
  // where the land falls to the desert.
  if (uHills > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uHillsBase;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float w = 1.0 + 0.55 * sin(az * (3.0 + fi) + fi * 1.7) + 0.35 * sin(az * (7.0 + 2.0 * fi) - fi * 0.9)
        + 0.18 * sin(az * (17.0 + 3.0 * fi) + fi * 2.3);
      float east = 0.5 + 0.5 * sin(az);
      float top = max(w, 0.08) * (0.011 + 0.007 * fi) * (1.0 - 0.35 * east);
      float m = smoothstep(top + 0.0015, top - 0.0015, hm);
      if (m <= 0.0) continue;
      vec3 ink = mix(uFog, uInk, (0.09 + 0.1 * fi) * (1.0 - 0.4 * east));
      ink = mix(ink, uFog, (1.0 - smoothstep(-0.004, top * 0.8, hm)) * 0.7);
      col = mix(col, ink, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Maple Valley: wooded ranges rolling away in four washes, far to near: the far ones tall and
  // blue in the haze, the near ones lower, darker and warmed with the forest's rust, each with
  // mist pooled along its foot (whole-number azimuth waves, so they close round the sky).
  if (uMaples > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uMaplesBase;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float w = 0.55 + 0.42 * sin(az * (4.0 + 2.0 * fi) + fi * 1.3)
        + 0.3 * sin(az * (11.0 + 3.0 * fi) - fi * 2.1)
        + 0.13 * sin(az * (27.0 + 5.0 * fi) + fi * 0.7)
        + 0.05 * sin(az * (67.0 + 9.0 * fi) - fi * 1.9);
      float top = max(w, 0.06) * (0.05 - 0.008 * fi);
      float m = smoothstep(top + 0.0015, top - 0.0015, hm);
      if (m <= 0.0) continue;
      vec3 ink = mix(uFog, uInk, 0.1 + 0.11 * fi);
      ink = mix(ink, uMapleRust, 0.05 + 0.09 * fi);
      ink = mix(ink, uFog, (1.0 - smoothstep(-0.004, top * 0.7, hm)) * 0.75);
      col = mix(col, ink, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Red Canyons: mesas and buttes on the horizon in three washes, far to near, each a deeper
  // wash of the red rock's shade with faint level strata, dissolving into the dust at the foot.
  if (uMesas > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uMesasBase;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float amp = 0.024 + 0.012 * fi;
      float top = mesa(az + fi * 2.3, 30.0 - fi * 7.0, fi * 13.0) * amp;
      float m = smoothstep(top + 0.0012, top - 0.0012, hm);
      if (m <= 0.0) continue;
      vec3 ink = mix(uFog, uMesaInk, 0.2 + 0.17 * fi);
      ink *= 0.97 + 0.05 * step(0.5, fract(hm * 160.0 + fi * 0.3));
      ink = mix(ink, uFog, (1.0 - smoothstep(-0.004, amp * 0.6, hm)) * 0.6);
      col = mix(col, ink, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Sea of Clouds: two ranges of great snow peaks standing out of the cloud sea far off, the
  // far range taller and paler. The face toward the sun is lit (and takes the sun's colour, so
  // the snow glows pink at sunrise), the other falls into blue shade; dark rock shows in
  // streaks down the faces, and every foot sinks into the haze of the cloud sea.
  if (uSummits > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uSummitsBase;
    float toSun = sin(atan(uSunDir.x, uSunDir.z) - az);
    float day = smoothstep(-0.1, 0.1, uSunDir.y);
    float bright = clamp(dot(uFog, vec3(0.4)) * 1.5, 0.3, 1.0);
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float amp = 0.12 - 0.05 * fi;
      float side;
      float top = summit(az + fi * 2.1, 30.0 + fi * 16.0, fi * 11.0, side) * amp;
      float m = smoothstep(top + 0.0012, top - 0.0012, hm);
      if (m <= 0.0) continue;
      float lit = 0.8 + 0.32 * side * clamp(toSun * 3.0, -1.0, 1.0) * day;
      vec3 snow = mix(uHorizon, vec3(1.0), 0.55) * bright;
      snow = mix(snow, snow * uSun, 0.35 * day) * lit;
      vec3 rock = mix(uTop, uFog, 0.45) * 0.72 * lit;
      float streak = smoothstep(0.55, 0.95, sin(az * 173.0 + hm * 60.0 + fi * 3.0) * sin(az * 41.0 - fi));
      float low = 1.0 - smoothstep(top * 0.25, top * 0.55, hm);
      vec3 mc = mix(snow, rock, clamp(streak * 0.55 + low * 0.5, 0.0, 1.0));
      mc = mix(mc, uFog, 0.5 - 0.22 * fi);
      mc = mix(mc, uFog, (1.0 - smoothstep(-0.004, top * 0.5, hm)) * 0.85);
      col = mix(col, mc, m);
      peak = max(peak, m);
    }
    // Below the feet (from altitude) the cloud sea's haze carries on to the world's edge.
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Coral Atolls: towering trade-wind cumulus over the sea horizon in two rows, the far row
  // smaller and hazier. Domed towers lit on the side toward the sun and taking its colour
  // (gold in the evening, pink at dusk), a cool shade on the far side and the flat base.
  if (uCumulus > 0.5) {
    float az = atan(d.x, d.z);
    float toSun = sin(atan(uSunDir.x, uSunDir.z) - az);
    float day = smoothstep(-0.1, 0.1, uSunDir.y);
    float bright = clamp(dot(uFog, vec3(0.4)) * 1.5, 0.35, 1.0);
    // Light across the sky as seen here: sideways toward the sun, and from above.
    vec2 light = normalize(vec2(clamp(toSun * 2.0, -1.0, 1.0), 0.6 + max(uSunDir.y, 0.0)));
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float hm = h - uCumulusBase * (0.6 + 0.4 * fi);
      if (hm < 0.0) continue;
      float amp = 0.045 + 0.035 * fi;
      float across;
      float top = cumulus(az + fi * 2.7, 26.0 - 8.0 * fi, fi * 9.0, across) * amp;
      if (top <= 0.0) continue;
      float m = smoothstep(top + 0.002, top - 0.002, hm) * smoothstep(0.0, 0.004, hm);
      if (m <= 0.0) continue;
      vec2 nrm = vec2(across, sqrt(max(1.0 - across * across, 0.0)));
      float lam = max(dot(nrm, light), 0.0) * mix(0.6, 1.0, day);
      float up = smoothstep(0.0, top * 0.6, hm);
      vec3 white = mix(uHorizon, vec3(1.0), 0.65) * bright;
      vec3 sunlit = mix(white, white * uSun * 1.15, 0.3 + 0.35 * (1.0 - smoothstep(0.1, 0.6, uSunDir.y)));
      vec3 shade = mix(uHorizon, uTop, 0.45) * 0.86 * bright + uFog * 0.08;
      vec3 cc = mix(shade, sunlit, clamp(lam * (0.55 + 0.45 * up) + 0.15 * up, 0.0, 1.0));
      cc = mix(cc, uFog, 0.4 - 0.22 * fi);
      col = mix(col, cc, m * 0.96);
      peak = max(peak, m);
    }
  }

  // Salt Mirror: the Andes' volcanoes standing round the salt, in two washes behind a low rim
  // of hills: lone cones of red-brown rock, the near ones darker, snow on their summits running
  // down the gullies. The face toward the sun takes its light (the snow glows pink at dusk),
  // the other falls into shade, and every foot dissolves into the haze over the salt.
  if (uVolcanoes > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uVolcanoBase;
    float toSun = sin(atan(uSunDir.x, uSunDir.z) - az);
    float day = smoothstep(-0.1, 0.1, uSunDir.y);
    float bright = clamp(dot(uFog, vec3(0.4)) * 1.5, 0.3, 1.0);
    // The rim of the basin: low, long hills (whole-number waves, so they close round the sky).
    float wv = 0.6 + 0.4 * sin(az * 5.0 + 1.3) + 0.25 * sin(az * 13.0 - 0.7) + 0.1 * sin(az * 31.0 + 2.0);
    float rim = max(wv, 0.1) * 0.011;
    float mr = smoothstep(rim + 0.0015, rim - 0.0015, hm);
    vec3 rimC = mix(uFog, uMesaInk, 0.14);
    rimC = mix(rimC, uFog, (1.0 - smoothstep(-0.004, rim * 0.8, hm)) * 0.6);
    col = mix(col, rimC, mr);
    peak = max(peak, mr);
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float amp = 0.075 + 0.035 * fi;
      float across;
      float vid;
      float top = volcano(az + fi * 2.4, 26.0 - fi * 8.0, fi * 7.0, across, vid) * amp;
      float m = smoothstep(top + 0.0012, top - 0.0012, hm);
      if (m <= 0.0) continue;
      float side = clamp(across * 4.0, -1.0, 1.0);
      float lit = 0.82 + 0.3 * side * clamp(toSun * 3.0, -1.0, 1.0) * day;
      vec3 rock = mix(uFog, mix(uMesaInk, uInk, 0.45), 0.3 + 0.2 * fi) * lit;
      // Bands of red and ochre ash down the flanks.
      rock *= 0.97 + 0.04 * sin(hm * 340.0 + across * 5.0 + vid);
      vec3 snow = mix(uHorizon, vec3(1.0), 0.55) * bright;
      snow = mix(snow, snow * uSun, 0.4 * day) * lit;
      float peakH = amp * (0.3 + 0.7 * pow(hash1(vid + 3.1), 2.0)) * 0.8;
      float gully = 0.2 * smoothstep(0.4, 1.0, sin(across * 23.0 + vid * 5.0)) * smoothstep(0.02, 0.2, abs(across));
      float line = peakH * (0.7 - gully + 0.03 * sin(across * 9.0 + vid));
      float cap = smoothstep(line - 0.0008, line + 0.0008, hm) * step(0.012, peakH);
      vec3 vc = mix(rock, snow, cap);
      vc = mix(vc, uFog, 0.42 - 0.2 * fi);
      vc = mix(vc, uFog, (1.0 - smoothstep(-0.004, top * 0.5, hm)) * 0.8);
      col = mix(col, vc, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Aurora Fjords: three curtains of light hung across the sky. Each has a sharp, wandering
  // lower hem and fades upward from green to violet, is combed into fine vertical rays that
  // shimmer, and swells and thins along its length. Drifts slowly; bloom halos the brightest.
  // Every azimuth frequency is a whole number, so the curtains close round the sky seamlessly.
  if (uAurora > 0.0 && h > 0.0) {
    float az = atan(d.x, d.z);
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float t = uTime * (0.03 + 0.012 * fi);
      // The hem folds back and forth (a sum of incommensurate waves), so the curtain hangs in
      // pleats instead of a flat band.
      float fold = sin(az * 3.0 + fi * 2.1 + t) + 0.6 * sin(az * 7.0 - fi * 1.3 - t * 1.7)
        + 0.35 * sin(az * 13.0 + fi * 4.0 + t * 2.3);
      float hem = 0.2 + 0.09 * fi + 0.035 * fold;
      float y = h - hem;
      float v = smoothstep(-0.01, 0.004, y) * (0.35 + 0.65 * exp(-max(y, 0.0) * 22.0))
        * exp(-max(y, 0.0) * (4.0 + 2.0 * fi));
      // Rays: two beating combs of different pitch, bent by the folds, so they bunch and thin.
      float bend = fold * 2.0 + az * 61.0 + fi * 5.0;
      float rays = 0.35 + 0.65 * (0.5 + 0.5 * sin(bend * 1.7)) * (0.5 + 0.5 * sin(az * 23.0 - t * 3.0 + fi));
      float swell = smoothstep(0.35, 0.9, 0.5 + 0.5 * sin(az * 2.0 + fi * 2.7 - t * 0.7));
      vec3 c = mix(vec3(0.25, 1.35, 0.7), vec3(0.65, 0.28, 1.0), smoothstep(0.02, 0.2, y));
      glow += c * v * rays * swell * (1.0 - 0.25 * fi);
    }
    col += glow * uAurora * smoothstep(0.0, 0.06, h) * (1.0 - peak);
  }


  // Ringmoon Shallows: the ringed gas giant this moon circles, hanging in the sky. A sphere seen
  // from far off (a ray against a unit-distance sphere), banded by latitude round its tilted
  // pole with a pale storm, lit as a gibbous by the sun and dim on its night side; its rings
  // a thin disc in the plane round its equator, with a gap, drawn behind or in front of it as
  // the ray meets them. The air in front veils it by day and the haze swallows it near the sea.
  if (uGiant > 0.5) {
    vec3 C = uGiantDir;
    vec3 pole = uGiantPole;
    float R = sin(uGiantSize);
    float b = dot(d, C);
    float disc = b * b - (1.0 - R * R);
    float tS = disc > 0.0 ? b - sqrt(disc) : 1e9;
    float dn = dot(d, pole);
    float tR = abs(dn) > 1e-4 ? dot(C, pole) / dn : -1.0;
    float day = smoothstep(-0.1, 0.2, uSunDir.y);
    float veil = mix(0.72, 0.95, uStars) * smoothstep(-0.01, 0.1, h);
    // Rings.
    float ringA = 0.0;
    vec3 ringC = vec3(0.0);
    if (tR > 0.0) {
      float rr = length(d * tR - C) / R;
      float band = smoothstep(1.32, 1.42, rr) * (1.0 - smoothstep(2.3, 2.42, rr));
      float gap = 1.0 - 0.8 * (1.0 - smoothstep(0.015, 0.045, abs(rr - 1.86)));
      float fine = 0.62 + 0.38 * sin(rr * 47.0) * sin(rr * 17.0 + 1.0);
      ringA = band * gap * fine * 0.75;
      // The giant's shadow falls across the rings behind it, away from the sun.
      vec3 rp = d * tR - C;
      float sh = dot(rp, uSunDir) < 0.0 ? smoothstep(R * 0.9, R * 1.05, length(rp - uSunDir * dot(rp, uSunDir))) : 1.0;
      vec3 ice = mix(vec3(0.93, 0.88, 0.76), vec3(0.78, 0.86, 0.84), smoothstep(1.4, 2.3, rr));
      ringC = ice * mix(uHorizon, vec3(1.0), 0.5) * mix(0.35, 1.05, day * sh) + uSun * 0.08 * day;
    }
    // The planet.
    float planet = 0.0;
    vec3 pc = vec3(0.0);
    if (disc > 0.0) {
      vec3 nrm = (d * tS - C) / R;
      float lat = dot(nrm, pole);
      float lon = atan(dot(nrm, cross(pole, C)), dot(nrm, C));
      float w = lat * 9.0 + 0.35 * sin(lat * 23.0 + lon * 2.0) + 0.15 * sin(lon * 7.0 + lat * 31.0);
      vec3 cream = vec3(0.93, 0.86, 0.7);
      vec3 amber = vec3(0.8, 0.56, 0.36);
      vec3 jade = vec3(0.45, 0.66, 0.6);
      pc = mix(cream, amber, smoothstep(-0.3, 0.6, sin(w)));
      pc = mix(pc, jade, smoothstep(0.55, 0.95, sin(w * 0.5 + 1.7)) * 0.6);
      // A pale oval storm in the southern bands.
      vec2 st = vec2((lon - 0.35) * 2.2, (lat + 0.32) * 5.5);
      pc = mix(pc, vec3(0.98, 0.93, 0.86), (1.0 - smoothstep(0.55, 1.0, length(st))) * 0.8);
      float lam = dot(nrm, uSunDir);
      float lit = smoothstep(-0.12, 0.3, lam);
      // The rings' shadow banding the lit face (where the line to the sun meets the ring plane).
      float tp = -dot(nrm * R, pole) / max(abs(dot(uSunDir, pole)), 1e-3) * sign(dot(uSunDir, pole));
      if (tp > 0.0) {
        float rs = length(C + nrm * R + uSunDir * tp - C) / R;
        pc *= 1.0 - 0.45 * smoothstep(1.35, 1.45, rs) * (1.0 - smoothstep(2.3, 2.4, rs));
      }
      vec3 nightSide = mix(uTop, uHorizon, 0.3) * 0.32 + ringC * 0.06;
      pc = mix(nightSide, pc * (0.5 + 0.65 * max(lam, 0.0)) * mix(vec3(1.0), uSun, 0.25), lit);
      // A soft atmosphere round the limb.
      float limb = pow(1.0 - max(dot(nrm, -d), 0.0), 3.0);
      pc = mix(pc, mix(uHorizon, vec3(0.9, 0.95, 0.85), 0.5), limb * 0.35 * lit);
      planet = smoothstep(0.0, 0.0006, disc);
    }
    vec3 gc = col;
    if (tR > 0.0 && tR > tS) gc = mix(gc, ringC, ringA);
    gc = mix(gc, pc, planet);
    if (tR > 0.0 && tR < tS) gc = mix(gc, ringC, ringA);
    float cover = max(planet, ringA);
    col = mix(col, gc, veil);
    peak = max(peak, cover * veil);
  }

  // The Dune Sea: far ridges of sand in three washes to the horizon, each lit on the face toward
  // the sun and shaded on the other, the farther paler and lower, all dissolving into the haze.
  if (uDunes > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uDunesBase;
    float toSun = sin(atan(uSunDir.x, uSunDir.z) - az);
    float day = smoothstep(-0.1, 0.1, uSunDir.y);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float amp = 0.02 + 0.012 * fi;
      float side;
      float top = duneRidge(az + fi * 1.9, 15.0 - fi * 4.0, fi * 5.0, side) * amp;
      float m = smoothstep(top + 0.0012, top - 0.0012, hm);
      if (m <= 0.0) continue;
      float lit = 0.84 + 0.3 * side * clamp(toSun * 3.0, -1.0, 1.0) * day;
      // Mostly haze: seen through a gap between near dunes, a darker ridge read as a solid
      // shape floating in the corridor's V. Only the lit faces warm a little toward the sand.
      vec3 dc = mix(uFog, uSand * lit, 0.1 + 0.07 * fi);
      dc = mix(dc, uFog, 1.0 - smoothstep(-0.002, top * 0.8, hm));
      col = mix(col, dc, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // The Storm Coast: squalls trailing curtains of rain over the sea, far headlands in two
  // washes, sheer at their seaward ends (the cliff faces catch the low sun), and a rainbow
  // standing opposite a low sun where the rain is.
  if (uStorm > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uStormBase;
    float toSun = sin(atan(uSunDir.x, uSunDir.z) - az);
    float day = smoothstep(-0.1, 0.1, uSunDir.y);
    float sunFacing = max(dot(normalize(vec2(d.x, d.z) + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.0);
    // Rain: each squall a curtain hanging from a dark cloud base, slanted by the wind, combed
    // into streaks, frayed at the foot; they drift slowly round the horizon.
    if (uRain > 0.0) {
      for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float n = 7.0 + 4.0 * fi;
        float x = ((az + uTime * (0.0035 + 0.002 * fi)) / 6.2831853 + 0.5) * n;
        float c = floor(x);
        float id = mod(c, n) + 31.0 + fi * 9.0;
        if (hash1(id) < 0.45) continue;
        float top = 0.05 + 0.05 * hash1(id + 1.3) - 0.012 * fi;
        float slant = (hm / top) * 0.12;
        float across = (fract(x) - 0.5 - (hash1(id + 2.1) - 0.5) * 0.3 + slant) / (0.12 + 0.12 * hash1(id + 3.3));
        float body = smoothstep(1.0, 0.45, abs(across));
        float fall = smoothstep(top, top * 0.55, hm) * smoothstep(-0.006, 0.004 + 0.01 * hash1(id + 4.4) * abs(across), hm);
        float streak = 0.7 + 0.3 * sin((across * 9.0 + hm * 60.0) * 6.0 + id) * sin(across * 31.0 - id);
        float a = body * fall * streak * uRain * (0.55 - 0.15 * fi);
        // The base of the squall cloud the curtain hangs from.
        float base = smoothstep(1.4, 0.6, abs(across)) * smoothstep(top - 0.01, top + 0.002, hm) * smoothstep(top + 0.045, top + 0.01, hm);
        vec3 rc = mix(uFog, uInk, 0.35) * mix(0.9, 1.0, day);
        // Rain between the eye and a low sun glows.
        rc = mix(rc, uFog + uSun * 0.25, sunFacing * sunFacing * 0.5 * day);
        col = mix(col, rc, clamp(a, 0.0, 0.8));
        col = mix(col, mix(uFog, uInk, 0.5) * 0.9, base * 0.6 * uRain);
      }
    }
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float amp = 0.014 + 0.01 * fi;
      float cliff;
      float side;
      float top = headland(az + fi * 2.7, 13.0 - fi * 4.0, fi * 11.0, cliff, side) * amp;
      float m = smoothstep(top + 0.0008, top - 0.0008, hm);
      if (m <= 0.0) continue;
      float lit = 0.86 + 0.25 * side * clamp(toSun * 3.0, -1.0, 1.0) * day;
      vec3 land = mix(uFog, uInk, 0.3 + 0.12 * fi) * lit;
      // A faint green of turf along the top in the near wash.
      land = mix(land, land * vec3(0.92, 1.06, 0.9), smoothstep(top * 0.7, top, hm) * fi);
      // The sheer seaward face: lighter rock lit by the low sun, or dark in its shadow.
      vec3 face = mix(uFog, uInk, 0.18) * (0.85 + 0.35 * side * clamp(toSun * 3.0, -1.0, 1.0) * day);
      face = mix(face, face * uSun, 0.25 * day);
      land = mix(land, face, cliff);
      land = mix(land, uFog, (1.0 - smoothstep(-0.003, top * 0.6, hm)) * 0.7);
      col = mix(col, land, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
    // The rainbow: the primary bow at 40.6-42.4 degrees round the antisolar point, red
    // outermost, a faint secondary at 50-53 with its colours reversed and the sky a shade
    // brighter inside the bow. Patchy: it shows only where the rain is.
    if (uRainbow > 0.0) {
      float ang = acos(clamp(dot(d, -uSunDir), -1.0, 1.0));
      float x1 = (ang - 0.7086) / 0.0314;
      float x2 = (0.925 - ang) / 0.05;
      float spot = smoothstep(0.35, 0.7, vnoise3(d * 3.0 + vec3(uTime * 0.01, 0.0, 0.0)));
      float fade = uRainbow * spot * (1.0 - 0.6 * peak) * smoothstep(-0.02, 0.03, h);
      vec3 spec1 = vec3(smoothstep(0.4, 0.85, x1), 1.0 - abs(x1 - 0.5) * 2.2, smoothstep(0.55, 0.1, x1));
      float band1 = smoothstep(-0.2, 0.1, x1) * smoothstep(1.2, 0.9, x1);
      vec3 spec2 = vec3(smoothstep(0.4, 0.85, x2), 1.0 - abs(x2 - 0.5) * 2.2, smoothstep(0.55, 0.1, x2));
      float band2 = smoothstep(-0.2, 0.1, x2) * smoothstep(1.2, 0.9, x2);
      float inside = smoothstep(0.45, 0.7, ang) * step(ang, 0.7086);
      col += (clamp(spec1, 0.0, 1.0) * band1 * 0.16 + clamp(spec2, 0.0, 1.0) * band2 * 0.05) * fade;
      col += uFog * inside * 0.05 * fade;
    }
  }
  // Ivy City: the rest of the empty city to the horizon, towers in two washes (the farther
  // taller and paler), green with ivy, dissolving into the haze at their feet.
  if (uSkyline > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uSkylineBase;
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float amp = 0.032 - 0.012 * fi;
      float vid;
      float top = farTowers(az + fi * 1.7, 70.0 - fi * 26.0, fi * 9.0, vid) * amp;
      float m = smoothstep(top + 0.0007, top - 0.0007, hm);
      if (m <= 0.0) continue;
      vec3 tc = mix(uFog, uInk, 0.14 + 0.1 * fi) * (0.96 + 0.06 * hash1(vid + 8.0));
      tc *= mix(vec3(1.0), vec3(0.9, 1.04, 0.88), 0.4 + 0.4 * fi);
      tc = mix(tc, uFog, (1.0 - smoothstep(-0.003, top * 0.7, hm)) * 0.75);
      col = mix(col, tc, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Firefly Bayou: the swamp forest on the horizon in two washes, the far one paler in the
  // haze, the near one darker and lower, both sinking into the mist on the water at their foot.
  if (uBayou > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uBayouBase;
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float amp = 0.0085 - 0.002 * fi;
      float top = treeLine(az + fi * 2.1, 150.0 - fi * 40.0, fi * 17.0) * amp;
      float m = smoothstep(top + 0.0006, top - 0.0006, hm);
      if (m <= 0.0) continue;
      vec3 tc = mix(uFog, uInk, 0.16 + 0.16 * fi) * vec3(0.94, 1.02, 0.92);
      tc = mix(tc, uFog, (1.0 - smoothstep(-0.003, top * 0.6, hm)) * 0.7);
      col = mix(col, tc, m);
      peak = max(peak, m);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // Glacier Shelf: a far range of dark rock and snow standing out of the ice on the horizon,
  // its faces toward the sun lit (pink under the midnight sun), and tabular bergs adrift on the
  // sea's rim, flat white tables with their sheer ends in blue shade. All of it sinks into the
  // pale haze of the ice at its foot.
  if (uIce > 0.5) {
    float az = atan(d.x, d.z);
    float hm = h - uIceBase;
    float toSun = sin(atan(uSunDir.x, uSunDir.z) - az);
    float day = smoothstep(-0.1, 0.1, uSunDir.y);
    float bright = clamp(dot(uFog, vec3(0.4)) * 1.5, 0.3, 1.0);
    vec3 snow = mix(uHorizon, vec3(1.0), 0.6) * bright;
    snow = mix(snow, snow * uSun, 0.3 * day);
    float side;
    float top = summit(az + 0.7, 38.0, 23.0, side) * 0.045;
    float m = smoothstep(top + 0.0009, top - 0.0009, hm);
    if (m > 0.0) {
      float lit = 0.82 + 0.3 * side * clamp(toSun * 3.0, -1.0, 1.0) * day;
      vec3 rock = mix(uTop, uInk, 0.6) * 0.75 * lit;
      // Snow on the slopes, the rock showing in bands and on the steep upper faces.
      float band = smoothstep(0.35, 0.9, sin(az * 211.0 + hm * 90.0) * sin(az * 57.0 + 1.3));
      float steep = smoothstep(top * 0.55, top * 0.85, hm);
      vec3 mc = mix(snow * lit, rock, clamp(band * 0.6 + steep * 0.45, 0.0, 1.0));
      mc = mix(mc, uFog, 0.45);
      mc = mix(mc, uFog, (1.0 - smoothstep(-0.003, top * 0.5, hm)) * 0.8);
      col = mix(col, mc, m);
      peak = max(peak, m);
    }
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float end;
      float bt = tableBerg(az + fi * 2.9, 44.0 - fi * 14.0, 41.0 + fi * 7.0, end) * (0.0035 + 0.003 * fi);
      float mb = smoothstep(bt + 0.0005, bt - 0.0005, hm) * smoothstep(-0.0015, 0.0, hm);
      if (mb <= 0.0) continue;
      vec3 shade = mix(uHorizon, vec3(0.55, 0.72, 0.95), 0.35) * bright * 0.82;
      vec3 bc = mix(snow * (0.95 + 0.1 * day), shade, end * 0.8);
      bc = mix(bc, uFog, 0.45 - 0.2 * fi);
      col = mix(col, bc, mb);
      peak = max(peak, mb);
    }
    col = mix(col, uFog, smoothstep(0.0, -0.03, hm) * 0.85);
  }

  // The Milky Way after dark: a soft band up from the horizon ahead and to the left (clear of
  // the moon, which rides ahead), arching overhead, brightest toward its core near the horizon,
  // clotted into clouds and split by dark lanes of dust, thick with faint stars.
  if (uMilky > 0.0 && h > 0.0 && peak < 0.99) {
    vec3 pole = normalize(vec3(-0.8, 0.25, 0.55));
    float lat = dot(d, pole);
    float n1 = vnoise3(d * 5.0);
    float n2 = vnoise3(d * 13.0 + 3.7);
    float n3 = vnoise3(d * 31.0 - 1.3);
    // A narrow clotted band inside a wide faint halo.
    float band = exp(-lat * lat / (0.008 + 0.012 * n1));
    float halo = exp(-lat * lat / 0.05);
    vec3 along = normalize(d - pole * lat + 1e-5);
    float core = pow(max(dot(along, normalize(vec3(0.56, 0.1, 0.82))), 0.0), 3.0);
    float lane = exp(-(lat - 0.015) * (lat - 0.015) / 0.0016) * smoothstep(0.3, 0.7, n2);
    float clots = smoothstep(0.25, 0.85, n2 * 0.7 + n3 * 0.5);
    float glow = (band * (0.35 + 0.9 * clots) + halo * 0.18) * (0.45 + 0.75 * core) * (1.0 - 0.8 * lane);
    vec3 mw = mix(vec3(0.6, 0.7, 1.0), vec3(1.0, 0.86, 0.68), core * 0.75);
    float lift = smoothstep(0.0, 0.2, h) * (1.0 - peak);
    col += mw * glow * 0.28 * uMilky * lift;
    vec3 sc = floor(d * 520.0);
    float sr = hash(sc + 17.0);
    float ss = step(1.0 - 0.05 * band - 0.006 * halo - 0.0015, sr) * smoothstep(0.4, 0.0, length(fract(d * 520.0) - 0.5));
    col += vec3(1.0, 0.97, 0.92) * ss * uMilky * lift * 0.7;
  }

  // Faint stars, only above the horizon haze; twinkle slowly.
  if (uStars > 0.0 && h > 0.02 && peak < 0.5) {
    vec3 cell = floor(d * 220.0);
    float r = hash(cell);
    float star = step(0.9965, r) * (0.5 + 0.5 * sin(uTime * (1.0 + r * 3.0) + r * 40.0));
    vec3 f = fract(d * 220.0) - 0.5;
    star *= smoothstep(0.35, 0.0, length(f));
    col += vec3(1.0, 0.96, 0.9) * star * uStars * smoothstep(0.02, 0.3, h) * 0.85;
  }
  // Firefly Bayou's moon: large and low over the water, warm, its seas faintly mottled, a soft
  // halo in the damp air. It takes the place of the small disc.
  if (uMoon > 0.0) {
    float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
    float R = 0.042 * uMoonSize;
    float disc = 1.0 - smoothstep(R * 0.94, R, ang);
    vec3 side = d - uSunDir * dot(d, uSunDir);
    float mar = vnoise3(side * 55.0 + 3.0) * 0.6 + vnoise3(side * 130.0) * 0.4;
    vec3 mc = mix(uSun * 1.12, uSun * 0.8, smoothstep(0.42, 0.68, mar));
    mc *= 1.0 - 0.18 * smoothstep(R * 0.6, R, ang);
    col = mix(col, mc, disc * uMoon * (1.0 - peak));
    col += uSun * exp(-max(ang - R, 0.0) * 24.0) * 0.1 * uMoon * (1.0 - peak * 0.6);
  }
  // Soft sun: a small disc plus two wide glows. Kept gentle so bloom does the rest. The disc
  // sets behind the mountain; the glow still spills over its shoulder.
  float s = max(dot(d, uSunDir), 0.0);
  float vis = smoothstep(-0.15, 0.05, uSunDir.y);
  col += uSun * (smoothstep(0.9985, 0.9993, s) * 0.9 * (1.0 - peak) * (1.0 - uMoon) + (pow(s, 40.0) * 0.35 + pow(s, 5.0) * 0.15) * (1.0 - 0.75 * uMoon)) * vis;
  // Diamond dust's halo round a low sun: a faint ring at 22 degrees, red on its inside edge,
  // and two sundogs beside the sun at the same height, brightest where the ring meets them,
  // with a spectrum's colour and a pale tail stretching away from the sun.
  if (uSundogs > 0.0) {
    float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
    float x = (ang - 0.384) / 0.03;
    float ring = exp(-x * x * 1.5) * smoothstep(-1.5, 0.0, x);
    vec3 spec = vec3(1.0 - smoothstep(0.0, 0.8, x) * 0.4, 0.85 + 0.15 * smoothstep(-0.5, 0.5, x), 0.6 + 0.4 * smoothstep(0.0, 1.0, x));
    float dy = (h - uSunDir.y) / 0.035;
    float sideways = exp(-dy * dy);
    float dog = sideways * exp(-max(x + 0.2, 0.0) * 0.7) * smoothstep(-1.2, 0.2, x);
    float glow = ring * 0.05 + dog * 0.32 * exp(-max(x, 0.0) * 0.9);
    col += mix(vec3(1.0), uSun, 0.35) * spec * glow * uSundogs * (1.0 - peak);
  }
  // Ringmoon's second sun: smaller, whiter, trailing the first round the sky.
  if (uGiant > 0.5) {
    float s2 = max(dot(d, uSun2Dir), 0.0);
    float vis2 = smoothstep(-0.12, 0.04, uSun2Dir.y);
    vec3 white = mix(uSun, vec3(1.0, 0.98, 0.95), 0.6);
    col += white * (smoothstep(0.9993, 0.9997, s2) * 0.9 * (1.0 - peak) + pow(s2, 90.0) * 0.25) * vis2;
  }

  // Tiny dither to stop gradient banding on 8-bit displays.
  col += (hash(vec3(gl_FragCoord.xy, uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * What a level paints into the sky beyond its world: nothing, Fuji, karst ridges, the aurora,
 * rolling hills, desert mesas, great snow peaks beyond a cloud sea, cumulus over the ocean, or
 * a ringed gas giant (with a second sun), wooded autumn ranges, volcanoes round a salt flat,
 * far dune ridges (with the Milky Way after dark), a stormy sea's far headlands, rain and
 * rainbow, the far towers of an empty city, or a polar range and tabular bergs (with a halo
 * and sundogs round a low sun), or a far swamp forest under a big low moon.
 */
export type Backdrop =
  | 'none'
  | 'fuji'
  | 'karst'
  | 'aurora'
  | 'hills'
  | 'mesas'
  | 'summits'
  | 'cumulus'
  | 'giant'
  | 'maples'
  | 'volcanoes'
  | 'dunes'
  | 'storm'
  | 'skyline'
  | 'ice'
  | 'bayou';

const RUST = new THREE.Color('#9a4a30');
const SAND = new THREE.Color('#e3a463');

export class Sky {
  readonly mesh: THREE.Mesh;
  backdrop: Backdrop = 'none';
  private readonly u: Record<string, THREE.IUniform>;

  constructor() {
    this.u = {
      uTop: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uFog: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uStars: { value: 0 },
      uTime: { value: 0 },
      uMountain: { value: 0 },
      // Ahead and to the right of the spawn, beside where the sun sets at dusk.
      uMountainDir: { value: new THREE.Vector2(0.5, -0.87).normalize() },
      uMountainBase: { value: 0 },
      uMountainFade: { value: 0.05 },
      uRidges: { value: 0 },
      uRidgeBase: { value: 0 },
      uInk: { value: new THREE.Color() },
      uAurora: { value: 0 },
      uHills: { value: 0 },
      uHillsBase: { value: 0 },
      uMesas: { value: 0 },
      uMesasBase: { value: 0 },
      uMesaInk: { value: new THREE.Color() },
      uSummits: { value: 0 },
      uSummitsBase: { value: 0 },
      uCumulus: { value: 0 },
      uCumulusBase: { value: 0 },
      uGiant: { value: 0 },
      uGiantDir: { value: new THREE.Vector3(0, 0, 1) },
      // The rings tilted ~20 degrees open to the spawn's view.
      uGiantPole: { value: new THREE.Vector3(0.5, 1, -0.1).normalize() },
      uGiantSize: { value: 0.2 },
      uSun2Dir: { value: new THREE.Vector3(0, 1, 0) },
      uMaples: { value: 0 },
      uMaplesBase: { value: 0 },
      uMapleRust: { value: new THREE.Color() },
      uVolcanoes: { value: 0 },
      uVolcanoBase: { value: 0 },
      uDunes: { value: 0 },
      uDunesBase: { value: 0 },
      uSkyline: { value: 0 },
      uSkylineBase: { value: 0 },
      uSand: { value: new THREE.Color() },
      uMilky: { value: 0 },
      uStorm: { value: 0 },
      uStormBase: { value: 0 },
      uRain: { value: 0 },
      uRainbow: { value: 0 },
      uIce: { value: 0 },
      uIceBase: { value: 0 },
      uSundogs: { value: 0 },
      uBayou: { value: 0 },
      uBayouBase: { value: 0 },
      uMoon: { value: 0 },
      uMoonSize: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
    this.mesh.frustumCulled = false;
    // Drawn after the opaque scene and depth-tested at the far plane (see the vertex shader):
    // the sky's shader, the dearest in the game per pixel, runs only where sky shows. On a
    // phone held upright the land hides more than half of it.
    this.mesh.renderOrder = 1;
    this.mesh.scale.setScalar(1000);
  }

  update(day: DayCycle, camera: THREE.Camera, time: number): void {
    const p = day.palette;
    this.u.uTop.value.copy(p.skyTop);
    this.u.uHorizon.value.copy(p.skyHorizon);
    this.u.uBottom.value.copy(p.skyBottom);
    this.u.uFog.value.copy(p.fog);
    this.u.uSun.value.copy(p.sun);
    this.u.uSunDir.value.copy(day.sunDir);
    this.u.uStars.value = p.stars;
    this.u.uTime.value = time;
    this.u.uMountain.value = this.backdrop === 'fuji' ? 1 : 0;
    this.u.uRidges.value = this.backdrop === 'karst' ? 1 : 0;
    this.u.uHills.value = this.backdrop === 'hills' ? 1 : 0;
    this.u.uMesas.value = this.backdrop === 'mesas' ? 1 : 0;
    this.u.uSummits.value = this.backdrop === 'summits' ? 1 : 0;
    this.u.uCumulus.value = this.backdrop === 'cumulus' ? 1 : 0;
    this.u.uGiant.value = this.backdrop === 'giant' ? 1 : 0;
    this.u.uMaples.value = this.backdrop === 'maples' ? 1 : 0;
    this.u.uVolcanoes.value = this.backdrop === 'volcanoes' ? 1 : 0;
    this.u.uDunes.value = this.backdrop === 'dunes' ? 1 : 0;
    const storm = this.backdrop === 'storm';
    this.u.uStorm.value = storm ? 1 : 0;
    this.u.uRain.value = storm ? Config.coast.rain : 0;
    // A rainbow needs the sun up behind the eye; physics hides it once the sun is high. Not by
    // the moon (the night's "sun"): it goes as the stars come out.
    this.u.uRainbow.value = storm
      ? Config.coast.rainbow *
        Math.min(Math.max((day.sunDir.y - 0.01) / 0.05, 0), 1) *
        (1 - Math.min(Math.max((p.stars - 0.1) / 0.3, 0), 1))
      : 0;
    this.u.uSkyline.value = this.backdrop === 'skyline' ? 1 : 0;
    const bayou = this.backdrop === 'bayou';
    this.u.uBayou.value = bayou ? 1 : 0;
    // The big moon comes out with the stars (the night's "sun" is the moon).
    this.u.uMoon.value = bayou ? Math.min(Math.max((p.stars - 0.45) / 0.4, 0), 1) : 0;
    this.u.uMoonSize.value = Config.bayou.moon;
    const ice = this.backdrop === 'ice';
    this.u.uIce.value = ice ? 1 : 0;
    // Sundogs need the sun up and low (they fade as it climbs past ~30 degrees) and diamond
    // dust in the air; never by the moon (the night's "sun").
    this.u.uSundogs.value = ice
      ? Config.glacier.sundogs *
        Math.min(Math.max((day.sunDir.y + 0.01) / 0.05, 0), 1) *
        Math.min(Math.max((0.5 - day.sunDir.y) / 0.25, 0), 1) *
        (1 - Math.min(Math.max((p.stars - 0.1) / 0.3, 0), 1))
      : 0;
    // The Milky Way comes out once the sky is properly dark.
    this.u.uMilky.value =
      this.backdrop === 'dunes' ? Math.max(0, (p.stars - 0.4) / 0.6) * Config.dunes.milkyWay : 0;
    if (this.backdrop === 'giant') {
      const R = Config.ringmoon;
      const ce = Math.cos(R.giantEl);
      this.u.uGiantDir.value.set(
        Math.sin(R.giantAz) * ce,
        Math.sin(R.giantEl),
        Math.cos(R.giantAz) * ce,
      );
      this.u.uGiantSize.value = R.giantSize;
      // The second sun trails the first round the sky, a little lower.
      const sd = day.sunDir;
      const c2 = Math.cos(R.sun2);
      const s2 = Math.sin(R.sun2);
      this.u.uSun2Dir.value
        .set(sd.x * c2 + sd.z * s2, sd.y - 0.06, -sd.x * s2 + sd.z * c2)
        .normalize();
    }
    // The aurora comes out with the stars.
    this.u.uAurora.value =
      this.backdrop === 'aurora' ? Math.max(0, (p.stars - 0.25) / 0.75) * Config.fjord.aurora : 0;
    // Elevation (as the sine the shader compares against) of a foot at sea level that far away.
    const drop = Config.world.waterLevel - camera.position.y;
    this.u.uMountainBase.value = drop / Math.hypot(drop, Config.city.mountainDistance);
    this.u.uRidgeBase.value = drop / Math.hypot(drop, Config.karst.ridgeDistance);
    this.u.uHillsBase.value = drop / Math.hypot(drop, Config.jerusalem.hillsDistance);
    this.u.uMesasBase.value = drop / Math.hypot(drop, Config.canyon.mesasDistance);
    this.u.uMaplesBase.value = drop / Math.hypot(drop, Config.maple.ridgeDistance);
    this.u.uVolcanoBase.value = drop / Math.hypot(drop, Config.salt.volcanoDistance);
    this.u.uDunesBase.value = drop / Math.hypot(drop, Config.dunes.ridgeDistance);
    this.u.uStormBase.value = drop / Math.hypot(drop, Config.coast.headlandsDistance);
    this.u.uSkylineBase.value = drop / Math.hypot(drop, Config.ivy.skylineDistance);
    this.u.uIceBase.value = drop / Math.hypot(drop, Config.glacier.rangeDistance);
    this.u.uBayouBase.value = drop / Math.hypot(drop, Config.bayou.treelineDistance);
    // The near ranges' rust: the forest's colour, dimmed with the hour's light.
    const lum = p.fog.r * 0.3 + p.fog.g * 0.55 + p.fog.b * 0.15;
    this.u.uMapleRust.value.copy(RUST).multiplyScalar(Math.min(1, Math.max(0.15, lum * 1.5)));
    // The far sand: the dunes' orange in the hour's light.
    this.u.uSand.value
      .copy(SAND)
      .multiply(p.sun)
      .multiplyScalar(Math.min(1.1, Math.max(0.2, lum * 1.3)));
    // The snow peaks stand out of the cloud sea, not the water far below it.
    const cdrop = Config.peaks.cloud - camera.position.y;
    this.u.uSummitsBase.value = cdrop / Math.hypot(cdrop, Config.peaks.summitsDistance);
    // The cumulus bases float well above the sea, far out over it.
    const bdrop = Config.atoll.cumulusBase - camera.position.y;
    this.u.uCumulusBase.value = bdrop / Math.hypot(bdrop, Config.atoll.cumulusDistance);
    // Ink: the upper sky deepened toward the ground light, so ridges darken with the day.
    this.u.uInk.value.copy(p.skyTop).lerp(p.hemiGround, 0.55).multiplyScalar(0.8);
    // Mesa shade: the ground light (red rock bounce by day) deepened toward the sky's top.
    this.u.uMesaInk.value.copy(p.hemiGround).lerp(p.skyTop, 0.25).multiplyScalar(0.85);
    this.u.uMountainFade.value = Config.city.mountainFootFade;
    this.mesh.position.copy(camera.position);
  }
}
