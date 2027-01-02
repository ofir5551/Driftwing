import * as THREE from 'three';
import { AIR, airUniforms, WAYS } from './air';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position * 10.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
varying vec3 vDir;
${WAYS}
${AIR}
float cell(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// (Read at full detail: round the back of the sky the bearing jumps, and a mip with it.)
vec4 n(vec2 uv) { return textureLod(tNoise, uv, 0.0); }
float starsAt(vec3 d, float size) {
  vec3 a = abs(d);
  vec2 f = a.x > a.y && a.x > a.z ? d.yz / a.x : a.y > a.z ? d.xz / a.y + 7.0 : d.xy / a.z + 15.0;
  f *= size;
  vec2 id = floor(f);
  float h = cell(id);
  vec2 o = fract(f) - 0.5 - (vec2(cell(id + 7.0), cell(id + 19.0)) - 0.5) * 0.7;
  return smoothstep(0.13, 0.0, length(o)) * step(h, 0.24) * (0.55 + 0.45 * sin(uTime * (1.0 + h * 9.0) + h * 90.0)) * (0.5 + h * 3.0);
}
// A lit ball in the sky: its light side toward the sun, craters or bands from the noise.
vec4 ball(vec3 d, vec3 at, float r, vec3 tint, vec3 sun, float banded) {
  float c = dot(d, at);
  float s = sin(r);
  float off = sqrt(max(0.0, 1.0 - c * c)) / s;
  float aw = fwidth(off) + 1e-4;
  if (c < 0.0 || off > 1.0 + aw) return vec4(0.0);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), at));
  vec3 up = cross(at, side);
  vec2 q = vec2(dot(d, side), dot(d, up)) / s;
  vec3 nn = normalize(side * q.x + up * q.y - at * sqrt(max(0.0, 1.0 - dot(q, q))));
  float marks = mix(n(q * 0.33 + r).r, n(vec2(q.x * 0.06 + r, q.y * 0.55 + 0.03 * n(q * 0.4).r)).b, banded);
  float lit = smoothstep(-0.12, 0.35, dot(nn, sun));
  vec3 col = tint * (0.55 + 0.75 * marks) * (0.13 + 1.05 * lit) + tint * 0.3 * pow(off, 5.0) * lit;
  return vec4(col, smoothstep(1.0 + aw, 1.0 - aw, off));
}
float heaps(vec2 q) {
  vec2 w = (n(q * 1.7 + 0.3).rb - 0.5) * 0.09;
  return n(q + w).r * 0.54 + n(q * 2.9 + w * 2.0).b * 0.27 + n(q * 7.3 + w * 3.0).r * 0.13 + n(q * 19.0).b * 0.06;
}
vec3 green(vec3 d, vec3 c) {
  vec3 sun = uSunLight[0];
  // Fair weather: heaps of cloud with flat feet, going over to lines of them at the horizon.
  vec2 p = d.xz / (max(d.y, 0.0) + 0.16);
  vec2 q = p * 0.13 + vec2(uTime * 0.0011, uTime * 0.0004);
  float heap = heaps(q);
  // Thicker toward the sun than here: the shaded side.
  float over = heaps(q + normalize(uSunTo[0].xz) * 0.022);
  float cover = smoothstep(0.52, 0.585, heap) * smoothstep(0.03, 0.16, d.y);
  vec3 lit = sun * 0.78 + uSkyLight[0] * 0.8;
  vec3 dim = uSkyLight[0] * 1.02 + sun * 0.2;
  vec3 cloud = mix(lit, dim, smoothstep(-0.05, 0.12, over - heap) * 0.8 + 0.2 * smoothstep(0.56, 0.75, heap));
  return mix(c, cloud, cover * 0.95);
}
vec3 tide(vec3 d, vec3 c) {
  vec3 sun = uSunLight[1];
  // High streaks the low sun sets alight, and towers of cloud far out at sea.
  vec2 p = d.xz / (max(d.y, 0.0) + 0.22);
  float streak = n(vec2(p.x * 0.05 + p.y * 0.03, p.y * 0.24 - p.x * 0.08) + uTime * 0.0006).r;
  float low = pow(max(dot(d, uSunTo[1]), 0.0), 3.0);
  c = mix(c, c * 0.72 + sun * (0.22 + 0.34 * low), smoothstep(0.48, 0.8, streak) * smoothstep(0.03, 0.2, d.y) * 0.8);
  float az = atan(d.x, d.z) / 6.2831853;
  float pile = n(vec2(az * 2.0 + 0.1, 0.3)).r * 0.25 + n(vec2(az * 9.0, 0.7)).g * 0.06 + n(vec2(az * 23.0, 0.2)).g * 0.02 - 0.09;
  float billow = n(vec2(az * 9.0, d.y * 3.4)).g;
  float in_ = smoothstep(pile, pile - 0.02, d.y);
  c = mix(c, mix(uMist[1] * 0.92, sun * 0.5 + uSkyLight[1] * 0.6, billow * smoothstep(0.0, 0.16, d.y)), in_ * 0.8);
  return c;
}
vec3 glowing(vec3 d, vec3 c) {
  // A river of lit gas from one horizon to the other, and three moons in a row.
  vec3 axis = normalize(vec3(0.72, 0.55, -0.42));
  float across = dot(d, axis);
  vec2 q = vec2(atan(d.x, d.z) * 0.16, across * 0.6);
  float gas = n(q + uTime * 0.0004).b * 0.6 + n(q * 2.7 + 0.4).g * 0.4;
  float band = exp(-across * across * 7.0) * smoothstep(0.3, 0.8, gas);
  vec3 tone = mix(vec3(0.95, 0.24, 0.72), vec3(0.16, 0.62, 1.0), smoothstep(0.35, 0.7, n(q * 1.3 + 0.2).r));
  c += tone * band * (0.16 + 0.42 * uDark[2]);
  vec3 sun = normalize(vec3(0.75, 0.3, -0.5));
  vec4 a = ball(d, normalize(vec3(-0.33, 0.36, 0.86)), 0.15, vec3(1.0, 0.66, 0.8), sun, 1.0);
  vec4 b = ball(d, normalize(vec3(-0.62, 0.52, 0.72)), 0.062, vec3(0.6, 0.86, 1.0), sun, 0.0);
  vec4 e = ball(d, normalize(vec3(-0.83, 0.62, 0.5)), 0.034, vec3(1.0, 0.92, 0.7), sun, 0.0);
  float soft = 0.82 + 0.18 * uDark[2];
  c = mix(c, a.rgb + c * 0.25, a.a * soft);
  c = mix(c, b.rgb + c * 0.2, b.a * soft);
  c = mix(c, e.rgb + c * 0.2, e.a * soft);
  return c;
}
vec3 frost(vec3 d, vec3 c) {
  // The aurora: curtains hung over the snow, drawn up by the night.
  float night = smoothstep(0.35, 1.0, uDark[3]);
  if (night > 0.0 && d.y > 0.02) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 9; i++) {
      float h = 0.55 + float(i) * 0.085;
      vec2 p = d.xz / (d.y + 0.1) * h;
      float warp = n(p * 0.05 + uTime * 0.0012).r;
      float fold = abs(n(vec2(p.x * 0.035 + warp * 0.22, p.y * 0.1 - p.x * 0.02 + uTime * 0.0009)).b - 0.5);
      float sheet = smoothstep(0.11, 0.0, fold);
      float ray = 0.35 + 0.65 * n(vec2(p.x * 0.3 + warp, p.y * 0.08)).g;
      float k = float(i) / 8.0;
      sum += mix(vec3(0.08, 1.0, 0.5), vec3(0.62, 0.2, 0.95), k * k) * sheet * ray * (1.0 - k * 0.6);
    }
    c += sum * 0.17 * night * smoothstep(0.02, 0.22, d.y);
  }
  return c;
}
void main() {
  vec3 d = normalize(vDir);
  float first;
  // (So far out that which side of any ring it lies on is a matter of direction alone.)
  int world = worldAt(cameraPosition + d * 2e5, first);
  vec3 c = skyIn(world, d);
  float dark = uDark[world];
  // The sun; after dark, the moon.
  float r = acos(clamp(dot(d, uSunTo[world]), -1.0, 1.0));
  float size = world == 1 ? 0.052 : 0.032;
  float aw = fwidth(r) + 0.0008;
  float disc = smoothstep(size + aw, size - aw, r);
  if (world != 2) {
    // (Near white at its heart, whatever colour its light: a strong yellow would clip to green.)
    float m = max(uSunLight[world].r, max(uSunLight[world].g, uSunLight[world].b));
    vec3 body = mix(mix(uSunLight[world] / max(m, 1e-3), vec3(1.0, 0.9, 0.72), 0.55) * 2.2, vec3(1.15, 1.2, 1.35), smoothstep(0.5, 0.95, dark));
    c = mix(c, body, disc);
  }
  if (dark > 0.05 && d.y > -0.02)
    c += vec3(0.9, 0.95, 1.0) * (starsAt(d, 46.0) + 0.5 * starsAt(d.yzx, 90.0)) * smoothstep(0.1, 1.0, dark) * smoothstep(0.0, 0.25, d.y) * (1.0 - disc);
  if (world == 0) c = green(d, c);
  else if (world == 1) c = tide(d, c);
  else if (world == 2) c = glowing(d, c);
  else c = frost(d, c);
  // Far country: soft downs, islands, great caps on thin stems, or a wall of peaks.
  float az = atan(d.x, d.z) / 6.2831853;
  for (int i = 0; i < 2; i++) {
    float k = float(i);
    float h;
    if (world == 0) h = 0.02 + 0.075 * n(vec2(az * (3.0 - k), 0.17 + k * 0.3)).r - 0.02 * k;
    else if (world == 1) h = 0.1 * max(0.0, n(vec2(az * (5.0 - k * 2.0), 0.52 + k * 0.2)).r - 0.56) - 0.004;
    else if (world == 2) {
      float u = az * (26.0 - k * 9.0);
      float id = floor(u);
      float at = fract(u) - 0.5;
      float tall = 0.035 + 0.1 * cell(vec2(id + 40.0, 3.0 + k)) * (0.7 + 0.3 * k);
      float wide = 0.2 + 0.26 * cell(vec2(id + 40.0, 9.0 + k));
      float cap = tall * (0.62 + 0.38 * sqrt(max(0.0, 1.0 - at * at / (wide * wide))));
      float under = tall * (0.62 - 0.12 * (1.0 - at * at / (wide * wide)));
      float stem = step(abs(at), 0.03 + 0.02 * smoothstep(tall * 0.5, 0.0, d.y));
      h = abs(at) < wide && d.y > under ? cap : stem > 0.5 ? under + 0.002 : 0.012 + 0.02 * n(vec2(az * 6.0, 0.4)).r;
    } else {
      float e = n(vec2(az * (4.0 - k), 0.61 + k * 0.21)).r;
      h = 0.03 + 0.2 * e * e + 0.03 * n(vec2(az * 17.0, 0.3 + k * 0.1)).g;
    }
    float aw2 = 0.0016;
    float in_ = smoothstep(h + aw2, h - aw2, d.y);
    vec3 tone = mix(uMist[world], uTop[world] * 0.55 + uLandLight[world] * 0.3, 0.3 + 0.16 * k);
    if (world == 3) {
      // Snow on the sunny side of every ridge.
      float e1 = n(vec2(az * 17.0 + 0.004, 0.3 + k * 0.1 + d.y)).g - n(vec2(az * 17.0, 0.3 + k * 0.1 + d.y)).g;
      tone = mix(tone, uMist[3] * 1.12 + uSunLight[3] * 0.12, smoothstep(-0.02, 0.05, e1) * 0.6);
    }
    if (world == 2) tone += mix(vec3(0.9, 0.2, 0.7), vec3(0.1, 0.7, 0.9), cell(vec2(floor(az * 26.0), 5.0))) * 0.07 * (0.3 + uDark[2]) * smoothstep(h - 0.02, h, d.y);
    c = mix(c, mix(mistIn(world, d), tone, smoothstep(0.0, 0.05, d.y)), in_ * (d.y > -0.05 ? 1.0 : 0.0) * 0.9);
  }
  if (first < 1.0) c = mix(c, mistIn(uHere, d), hazeOver(2e5 * first));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** The four skies on one dome: every ray asks which world it ends in. */
export class GatesSky {
  readonly mesh: THREE.Mesh;

  constructor() {
    const m = new THREE.ShaderMaterial({
      uniforms: airUniforms,
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.name = 'gates-sky';
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
