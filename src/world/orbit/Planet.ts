import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { bakeNoiseTile, TILE } from './noiseTile';

/**
 * How far the sun has gone below what its palette says (rad). After dark a level's "sun" is the
 * moon, a light high up; the real sun has to have set behind the Earth by then.
 */
export const sunSink = (stars: number): number => 1.25 * smoothstep(0.55, 0.95, stars);
export const moonShare = (stars: number): number => smoothstep(0.62, 0.92, stars);

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position * 10.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
uniform sampler2D uTile;
uniform vec3 uSun;
uniform vec3 uMoon;
uniform float uMoonUp;
uniform float uTime;
uniform float uEye;
uniform vec2 uScroll;
uniform float uStars;
uniform float uCities;
uniform float uAurora;
varying vec3 vDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// One layer of stars: a point in some of the cells of a grid over the sky.
vec3 starLayer(vec3 d, float n, float share, float size) {
  vec3 q = d * n;
  vec3 c = floor(q);
  float h = hash3(c);
  if (h > share) return vec3(0.0);
  vec3 o = vec3(hash3(c + 7.1), hash3(c + 13.7), hash3(c + 29.3)) * 0.6 + 0.2;
  float r = length(q - c - o);
  float k = h / share;
  float tw = 0.75 + 0.25 * sin(uTime * (0.8 + 2.0 * k) + k * 40.0);
  vec3 tint = mix(vec3(1.0, 0.82, 0.62), vec3(0.66, 0.8, 1.0), fract(k * 7.3));
  return tint * smoothstep(size, 0.0, r) * (0.25 + 1.6 * k * k * k) * tw;
}

// The tile at scale times the ground's uv, whose own derivatives are gx and gy.
vec4 ground(vec2 uv, float scale, vec2 gx, vec2 gy) {
  return textureGrad(uTile, uv, gx * scale, gy * scale);
}

vec3 space(vec3 d) {
  vec3 col = mix(vec3(0.0035, 0.005, 0.014), vec3(0.006, 0.0075, 0.022), smoothstep(-0.3, 1.0, d.y));
  // The Milky Way: a band along a tilted great circle, dust lanes down its middle.
  vec3 pole = normalize(vec3(0.82, 0.42, 0.38));
  vec3 e1 = normalize(cross(pole, vec3(0.0, 1.0, 0.0)));
  vec3 e2 = cross(pole, e1);
  float h = dot(d, pole);
  vec2 uv = vec2(atan(dot(d, e1), dot(d, e2)) * 0.31830989, h * 0.9);
  vec4 a = textureLod(uTile, uv * vec2(1.0, 1.0), 1.0);
  vec4 b = textureLod(uTile, uv * vec2(3.0, 3.0) + 0.37, 1.0);
  float band = exp(-pow(h * 4.6 + (a.b - 0.5) * 0.7, 2.0));
  float dust = smoothstep(0.42, 0.78, a.r * 0.55 + b.g * 0.45) * exp(-pow(h * 8.5, 2.0));
  float glow = band * (0.45 + 0.75 * b.r) * (1.0 - 0.8 * dust);
  vec3 way = mix(vec3(0.13, 0.16, 0.34), vec3(0.42, 0.3, 0.36), clamp(a.g * 1.2 * band, 0.0, 1.0));
  // Clouds of glowing gas, few and faint.
  float gas = smoothstep(0.6, 0.95, a.g) * band;
  col += (way * glow * 0.42 + vec3(0.3, 0.07, 0.2) * gas * 0.14) * uStars;
  col += (starLayer(d, 95.0, 0.05 + 0.05 * band, 0.17) + starLayer(d, 46.0, 0.028, 0.13) * 2.6) * uStars;
  return col;
}

void main() {
  vec3 d = normalize(vDir);
  float b = uEye * d.y;
  float disc = b * b - (uEye * uEye - 1.0);
  float on = b < 0.0 ? disc : -1.0;
  // Closest the ray comes to the Earth's middle: its height over the ground where it misses.
  // (Looking up it only climbs away from here.)
  float alt = b < 0.0 ? sqrt(max(uEye * uEye - b * b, 0.0)) - 1.0 : uEye - 1.0 + b;
  vec3 limb = normalize(vec3(0.0, uEye, 0.0) - d * b);
  float t = -b - sqrt(max(disc, 0.0));
  vec3 P = vec3(0.0, uEye, 0.0) + d * t;
  // Its derivatives are taken here, before any branch, so the ground's many lookups run only
  // where there is ground (half the screen is sky).
  vec2 uv = P.xz + uScroll;

  vec2 gx = dFdx(uv);
  vec2 gy = dFdy(uv);

  vec3 col;
  if (on < 0.0) {
    col = space(d);
  } else {
    // A great slow storm, one to a wide square: the uv turned round its middle.
    vec2 sq = fract(uv / 1.15 + vec2(0.13, 0.62)) - 0.5;
    float sr = dot(sq, sq);
    float sa = 5.5 * exp(-sr * 150.0);
    mat2 turn = mat2(cos(sa), sin(sa), -sin(sa), cos(sa));
    vec2 cuv = uv + (turn * sq - sq) * 1.15 + uTime * vec2(0.00016, 0.0);

    vec4 n0 = ground(uv * 0.83, 0.83, gx, gy);
    vec4 n1 = ground(uv * 2.7 + 0.31, 2.7, gx, gy);
    vec4 n2 = ground(uv * 9.0 + 0.77, 9.0, gx, gy);
    vec4 n3 = ground(uv * 31.0, 31.0, gx, gy);
    vec4 n4 = ground(uv * 105.0, 105.0, gx, gy);
    vec2 w = (n1.br - 0.5) * 0.035;
    vec4 c0 = ground(cuv * 1.9 + w, 1.9, gx, gy);
    vec4 c1 = ground(cuv * 6.3 + w * 3.0 + 0.2, 6.3, gx, gy);
    vec4 c2 = ground(cuv * 24.0 + w * 5.0, 24.0, gx, gy);
    vec4 c3 = ground(cuv * 88.0, 88.0, gx, gy);
    vec2 off = -uSun.xz * 0.0034;
    vec4 s1 = ground((cuv - off) * 6.3 + w * 3.0 + 0.2, 6.3, gx, gy);
    vec4 s2 = ground((cuv - off) * 24.0 + w * 5.0, 24.0, gx, gy);

    vec3 N = normalize(P);
    float mu = max(-dot(d, N), 0.0);
    float day = dot(N, uSun);
    float lit = smoothstep(-0.035, 0.16, day);
    // Low sun: long reddened light in a band along the day's edge.
    vec3 light = mix(vec3(1.0, 0.36, 0.14), vec3(1.0, 0.95, 0.88), smoothstep(0.0, 0.3, day)) * lit;

    float h = n0.r * 0.52 + n1.r * 0.27 + n2.r * 0.13 + n3.r * 0.06 + n4.r * 0.02;
    float land = smoothstep(0.505, 0.513, h);
    float shelf = smoothstep(0.43, 0.51, h);
    float wet = n0.b * 0.6 + n1.b * 0.3 + n2.b * 0.1;
    vec3 sea = mix(vec3(0.004, 0.026, 0.085), vec3(0.012, 0.15, 0.22), shelf * shelf);
    vec3 soil = mix(vec3(0.42, 0.26, 0.12), vec3(0.07, 0.15, 0.045), smoothstep(0.4, 0.56, wet));
    soil = mix(soil, vec3(0.33, 0.27, 0.17), smoothstep(0.57, 0.68, h) * 0.8);
    soil *= 0.62 + 0.5 * n3.r + 0.35 * n4.r;
    soil = mix(soil, vec3(0.75, 0.78, 0.82), smoothstep(0.665, 0.72, h + n3.g * 0.03));
    vec3 surf = mix(sea, soil, land);

    float body = c0.g * 0.5 + c0.b * 0.18;
    float cl = body + c1.g * 0.27 + c2.g * 0.13 + c3.g * 0.05;
    float eye = smoothstep(0.00002, 0.0002, sr);
    float storm = exp(-sr * 260.0);
    float cloud = smoothstep(0.63 - 0.17 * storm, 0.77 - 0.13 * storm, cl) * eye;
    float shade = clamp((s1.g - c1.g) * 0.9 + (s2.g - c2.g) * 0.6, -0.4, 0.6);

    float spec = pow(max(dot(reflect(d, N), uSun), 0.0), 90.0);
    vec3 dayCol = surf * light * 1.5;
    dayCol += light * vec3(1.0, 0.86, 0.66) * spec * (1.0 - land) * 1.1;
    dayCol = mix(dayCol, light * (0.8 - 0.95 * shade) * vec3(0.95, 0.97, 1.0), cloud * 0.93);

    // The night side: towns strung along the coasts, moonlit cloud over them.
    float dark = 1.0 - smoothstep(-0.12, 0.05, day);
    float moonlit = max(dot(N, uMoon), 0.0) * uMoonUp;
    vec3 nightCol = surf * (0.05 + 0.25 * moonlit) + vec3(0.0015, 0.004, 0.012);
    nightCol = mix(nightCol, vec3(0.05, 0.07, 0.13) * (0.12 + 0.9 * moonlit) * (1.0 - shade), cloud * 0.9);
    float folk = pow(smoothstep(0.42, 0.8, n1.b * 0.4 + n2.b * 0.6), 1.5) * (0.25 + 0.75 * smoothstep(0.58, 0.512, h));
    float towns = ground(uv * 13.0, 13.0, gx, gy).a * 0.8 + ground(uv * 37.0 + 0.4, 37.0, gx, gy).a * 0.7 * n2.g;
    float streets = smoothstep(0.7, 0.95, n2.g) * 0.1;
    vec3 lamp = mix(vec3(1.0, 0.52, 0.18), vec3(1.0, 0.8, 0.5), n3.b);
    nightCol += lamp * (towns + streets) * folk * land * uCities * (1.0 - cloud * 0.82);
    // Lightning inside a far cloud, now and then.
    float cellF = floor(uTime * 2.3);
    vec2 strike = vec2(fract(sin(cellF * 12.9) * 43758.5), fract(sin(cellF * 78.2) * 12543.1)) - 0.5;
    float flash = exp(-dot(P.xz - strike * 0.5, P.xz - strike * 0.5) * 9000.0)
      * step(0.45, fract(sin(cellF * 3.7) * 951.1)) * exp(-fract(uTime * 2.3) * 5.0);
    nightCol += vec3(0.6, 0.7, 1.2) * flash * smoothstep(0.3, 0.7, cl);

    col = dayCol + nightCol * dark;

    // The air between: thin looking straight down, deep blue toward the edge.
    float haze = pow(1.0 - mu, 3.2);
    vec3 air = mix(vec3(0.85, 0.3, 0.12), vec3(0.13, 0.36, 0.95), smoothstep(-0.02, 0.22, day)) * lit;
    col = mix(col, air * 0.95, clamp(haze * 0.9 + 0.05 * lit, 0.0, 1.0) * (0.25 + 0.75 * lit));
    col += vec3(0.02, 0.07, 0.1) * haze * dark * 0.5;
  }

  // The rim: air lit from behind, thickest at the ground, fading up into the dark.
  float up = max(alt, 0.0);
  float rim = on < 0.0 ? 1.0 : 0.0;
  float limbDay = dot(limb, uSun);
  float toSun = max(dot(d, uSun), 0.0);
  float rimLit = smoothstep(-0.2, 0.12, limbDay);
  vec3 low = mix(vec3(1.4, 0.36, 0.08), vec3(0.4, 0.75, 1.5), smoothstep(-0.02, 0.2, limbDay));
  vec3 high = mix(vec3(0.16, 0.3, 0.85), vec3(0.1, 0.3, 1.1), smoothstep(-0.1, 0.2, limbDay));
  float thick = exp(-up / 0.0042);
  col += rim * rimLit * (low * thick * 1.15 + high * exp(-up / 0.011) * 0.42);
  // Before sunrise the light creeps round the edge from where the sun is.
  float creep = pow(toSun, 14.0) * smoothstep(-0.5, -0.2, uSun.y);
  col += rim * creep * (vec3(1.5, 0.5, 0.14) * thick + vec3(0.12, 0.25, 0.7) * exp(-up / 0.012) * 0.6);
  // Night's own thin green line over the Earth's edge, and the aurora standing on it.
  float darkRim = 1.0 - rimLit;
  col += rim * darkRim * vec3(0.12, 0.42, 0.2) * exp(-pow((up - 0.0085) / 0.0016, 2.0)) * 0.55;
  col += rim * darkRim * vec3(0.03, 0.09, 0.14) * thick;
  float az = atan(d.x, d.z);
  float curtain = textureLod(uTile, vec2(az * 0.95 + uTime * 0.0016, 0.21), 2.0).r;
  float rays = textureLod(uTile, vec2(az * 7.0 - uTime * 0.004, 0.63), 0.0).g;
  float tall = 0.003 + 0.011 * rays * curtain;
  float a0 = smoothstep(0.35, 0.95, curtain) * smoothstep(0.002, 0.008, up) * exp(-max(up - 0.006, 0.0) / tall);
  vec3 aur = mix(vec3(0.1, 1.0, 0.5), vec3(0.75, 0.2, 0.9), smoothstep(0.009, 0.024, up));
  col += rim * darkRim * aur * a0 * (0.3 + 0.9 * rays) * 0.6 * uAurora;

  // The sun: white and hard-edged out here, hidden by the Earth as it goes under.
  float sunUp = smoothstep(-0.012, 0.012, (uSun.y > 0.0 ? 1.0 : sqrt(max(uEye * uEye * (1.0 - uSun.y * uSun.y), 0.0)) - 1.0));
  float ang = acos(clamp(dot(d, uSun), -1.0, 1.0));
  float disk = smoothstep(0.03, 0.026, ang) * rim;
  vec3 hot = mix(vec3(1.0, 0.6, 0.3), vec3(1.0, 0.95, 0.88), smoothstep(-0.28, -0.05, uSun.y));
  col += hot * (disk * 14.0 + sunUp * (exp(-ang * 26.0) * 1.5 + exp(-ang * 6.5) * 0.2));
  // Fine rays round it, still.
  vec3 sx = normalize(cross(uSun, vec3(0.0, 1.0, 0.0)));
  vec2 sp = vec2(dot(d, sx), dot(d, cross(sx, uSun)));
  float ra = abs(sin(atan(sp.y, sp.x) * 4.0));
  col += hot * sunUp * pow(1.0 - ra, 14.0) * exp(-ang * 9.0) * 0.55;

  // The moon: a small bright face with its seas.
  float ma = acos(clamp(dot(d, uMoon), -1.0, 1.0));
  if (ma < 0.075 && on < 0.0) {
    vec3 mx = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
    vec2 mp = vec2(dot(d, mx), dot(d, cross(mx, uMoon))) / 0.05;
    float face = smoothstep(1.0, 0.96, length(mp));
    float seas = smoothstep(0.42, 0.66, textureLod(uTile, mp * 0.16 + 0.4, 1.0).r);
    col = mix(col, vec3(1.25, 1.22, 1.12) * (1.0 - 0.42 * seas), face * uMoonUp);
  }
  col += vec3(0.4, 0.5, 0.75) * exp(-ma * 11.0) * 0.16 * uMoonUp;

  // A falling star far below, burning along the top of the air.
  float era = floor(uTime / 5.5);
  float k = fract(uTime / 5.5) * 5.5;
  if (on > 0.0 && k < 1.1) {
    vec2 from = vec2(fract(sin(era * 91.7) * 4375.5) - 0.5, fract(sin(era * 41.3) * 1543.1) - 0.5) * 0.34;
    float dirA = fract(sin(era * 17.1) * 951.3) * 6.2831853;
    vec2 dv = vec2(cos(dirA), sin(dirA));
    vec2 rel = P.xz - from - dv * k * 0.05;
    float al = dot(rel, dv);
    float ac = dot(rel, vec2(-dv.y, dv.x));
    float tail = al < 0.0 ? exp(al * 190.0) : exp(-al * 3000.0);
    col += vec3(0.8, 1.0, 1.2) * tail * exp(-ac * ac * 6.0e6) * sin(k / 1.1 * 3.1416)
      * (1.0 - smoothstep(-0.05, 0.15, dot(normalize(P), uSun))) * 1.6;
  }

  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Everything beyond the scenery: the Earth below, its edge and its air, and space. One dome
 * round the eye at the far plane, painted per pixel: the ray either meets a sphere (whose edge
 * lies `Config.orbit.dip` below level) or passes it. The ground slides by slowly (the garden
 * is in orbit), day and night cross it with the level's sun, towns light the dark side.
 */
export class Planet {
  readonly mesh: THREE.Mesh;
  /** Where the sun is drawn (below the Earth's edge at night). */
  readonly sun = new THREE.Vector3(0, 1, 0);
  readonly tile: THREE.DataTexture;
  private readonly material: THREE.ShaderMaterial;
  private readonly side = new THREE.Vector3();

  constructor(seed: number) {
    const tex = new THREE.DataTexture(bakeNoiseTile(seed), TILE, TILE, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.tile = tex;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTile: { value: tex },
        uSun: { value: this.sun },
        uMoon: { value: new THREE.Vector3(0, 1, 0) },
        uMoonUp: { value: 0 },
        uTime: { value: 0 },
        uEye: { value: 1.05 },
        uScroll: { value: new THREE.Vector2() },
        uStars: { value: 1 },
        uCities: { value: 1 },
        uAurora: { value: 1 },
      },
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), this.material);
    this.mesh.frustumCulled = false;
    // After the solid scenery, so the paint only runs where there is sky left to fill.
    this.mesh.renderOrder = 1;
    this.mesh.name = 'planet';
  }

  frame(time: number, day: DayCycle, px: number, pz: number): void {
    const O = Config.orbit;
    const u = this.material.uniforms;
    const p = day.palette;
    const el = Math.max(p.sunElevation - sunSink(p.stars), -1.2);
    // The same bearing as the level's light, at the drawn height.
    this.side.copy(day.sunDir).setY(0).normalize();
    this.sun.copy(this.side).multiplyScalar(Math.cos(el)).setY(Math.sin(el));
    u.uMoon.value.copy(day.sunDir);
    u.uMoonUp.value = moonShare(p.stars);
    u.uTime.value = time;
    u.uEye.value = 1 / Math.cos(O.dip);
    // The Earth turns under the garden; flying on slides it a little more.
    u.uScroll.value.set(px * 3e-5, pz * 3e-5 + time * O.turnSpeed + 0.4);
    u.uStars.value = O.stars * (0.4 + 0.6 * p.stars);
    u.uCities.value = O.cities;
    // It pales as the sun comes near the Earth's edge.
    u.uAurora.value = O.aurora * (1 - smoothstep(-0.7, -0.26, el));
  }

  dispose(): void {
    this.tile.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
