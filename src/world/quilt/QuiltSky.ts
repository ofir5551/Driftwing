import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { AIR_PARS, YEAR_PARS, yearUniforms } from './wool';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position * 10.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
${YEAR_PARS}
${AIR_PARS}
uniform sampler2D tWool;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uFog;
uniform vec3 uSunCol;
uniform vec3 uSunDir;
uniform vec3 uThread;
uniform float uWoolTime;
varying vec3 vDir;

// Cloud appliques: in every cell of a ring round the sky, maybe a cloud cut from white felt.
// Returns how far inside its edge we are (rad; < 0 outside), and which cloud it is.
float felt(float a, float e, float n, float at, float size, uint seed, out float id) {
  float t = (a / 6.2831853 + uWoolTime * 0.0012 * (0.6 + at)) * n;
  float best = -1.0;
  id = 0.0;
  for (int k = -1; k <= 1; k++) {
    float i = floor(t) + float(k);
    float c = mod(i, n);
    float h = cellHash(c, 3.0, seed);
    if (h > 0.62) continue;
    float h2 = cellHash(c, 9.0, seed);
    float w = size * (0.75 + 0.7 * h2);
    vec2 p = vec2((t - i - 0.3 - 0.4 * h2) / n * 6.2831853 * cos(at), e - at - (h - 0.3) * 0.16);
    // Four discs on a flat hem.
    float d = w * 0.52 - length((p - vec2(0.0, w * 0.2)));
    d = max(d, w * 0.38 - length(p - vec2(-w * 0.62, w * 0.06)));
    d = max(d, w * 0.42 - length(p - vec2(w * 0.58, w * 0.1)));
    d = max(d, w * 0.24 - length(p - vec2(w * 1.02, 0.0)));
    d = min(d, p.y + w * 0.16);
    if (d > best) { best = d; id = h * 7.0 + h2; }
  }
  return best;
}

// A ridge of hills at azimuth a, closing on itself.
float ridge(float a, float k) {
  return 0.5 + 0.28 * sin(a * (3.0 + k) + k * 2.1) + 0.17 * sin(a * (7.0 + 2.0 * k) + k * 5.0)
    + 0.05 * sin(a * (17.0 + k) + k);
}

void main() {
  vec3 d = normalize(vDir);
  float e = asin(clamp(d.y, -1.0, 1.0));
  float a = atan(d.x, d.z);
  float s = uYear - aside(d.xz + vec2(1e-5)) * uYearSpread;
  float winter = winterAt(s);
  vec3 air = airOf(s);
  float fib = texture2D(tWool, vec2(a * 2.2, e * 3.1)).b - 0.5;
  float blot = texture2D(tWool, vec2(a * 0.48, e * 0.8)).r - 0.5;

  // Dyed cloth: the horizon's light soaking up into the blue.
  vec3 low = uHorizon * air;
  vec3 top = mix(uTop, uTop * 0.55 + uHorizon * 0.42, winter * 0.75 * (1.0 - uDark));
  vec3 c = mix(low, top, smoothstep(-0.02, 0.85, e + blot * 0.1));
  c *= 1.0 + fib * 0.07;

  // Stars: cross-stitches, each in its own square of the weave.
  if (uDark > 0.02) {
    vec2 g = vec2(a * 15.0 * max(cos(e), 0.3), e * 15.0);
    // (Rows of one width; where cos thins them they are only closer set.)
    g.x = a * floor(15.0 * max(cos(floor(e * 15.0) / 15.0), 0.15));
    vec2 id = floor(g);
    float h = cellHash(id.x, id.y, 71u);
    vec2 o = fract(g) - 0.5 - (vec2(cellHash(id.x, id.y, 72u), cellHash(id.x, id.y, 73u)) - 0.5) * 0.6;
    float size = 0.05 + 0.09 * fract(h * 31.0);
    vec2 x = abs(vec2(o.x + o.y, o.x - o.y)) * 0.7071;
    float w = fwidth(g.y) * 0.7 + 0.012;
    float star = smoothstep(w, w * 0.3, min(x.x, x.y)) * smoothstep(size + w, size, max(x.x, x.y));
    float tw = 0.7 + 0.3 * sin(uWoolTime * (1.0 + h * 2.0) + h * 40.0);
    c += vec3(1.0, 0.93, 0.78) * star * step(h, 0.34) * tw * uDark * 1.3 * smoothstep(0.05, 0.2, e);

    // Over the winter side hang the northern lights: long skeins of green and rose.
    float n = texture2D(tWool, vec2(a * 0.32 + uWoolTime * 0.004, 0.3)).r;
    float n2 = texture2D(tWool, vec2(a * 1.1 - uWoolTime * 0.009, 0.7)).g;
    for (int k = 0; k < 2; k++) {
      float f = float(k);
      float foot = 0.2 + f * 0.17 + (n - 0.5) * 0.34 + 0.05 * sin(a * 3.0 + f * 2.0 + uWoolTime * 0.06);
      float up = (e - foot) / (0.3 + 0.16 * n2);
      float skein = 0.74 + 0.2 * sin(a * 96.0 + n2 * 26.0 + uWoolTime * 0.4) + 0.14 * sin(a * 231.0 + n * 40.0);
      float glow = smoothstep(0.0, 0.07, up) * exp(-max(up, 0.0) * 2.6) * (0.35 + 0.9 * n2) * skein;
      c += mix(vec3(0.16, 0.95, 0.5), vec3(0.8, 0.28, 0.75), clamp(up * 0.9, 0.0, 1.0))
        * glow * uDark * winter * (0.85 - 0.3 * f);
    }
  }

  // The sun (after dark the moon): a felt disc, sewn on.
  float r = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
  float aw = fwidth(r) + 0.0012;
  c += uSunCol * 0.26 * exp(-r * 6.5) * (1.0 - 0.5 * uDark);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
  vec3 over = cross(uSunDir, side);
  float turn = atan(dot(d, over), dot(d, side));
  float ray = abs(fract(turn / 6.2831853 * 16.0 + uWoolTime * 0.004) - 0.5);
  float rays = smoothstep(0.17, 0.12, ray) * smoothstep(0.1, 0.104, r) * smoothstep(0.142, 0.138, r);
  c = mix(c, uSunCol * 1.2, rays * (1.0 - uDark) * 0.8);
  float disc = smoothstep(0.084 + aw, 0.084 - aw, r);
  // By night the moon: paler wool, with a few darker patches let in.
  vec2 face = vec2(cos(turn), sin(turn)) * r / 0.084;
  float seas = smoothstep(0.3, 0.24, length(face - vec2(-0.3, 0.25))) + smoothstep(0.2, 0.15, length(face - vec2(0.35, -0.1)))
    + smoothstep(0.16, 0.11, length(face - vec2(-0.05, -0.45)));
  vec3 moon = vec3(0.8, 0.79, 0.72) * (1.0 - 0.16 * seas + fib * 0.12);
  c = mix(c, mix(uSunCol * 1.12 + fib * 0.1, moon, uDark), disc);
  float sewn = smoothstep(0.0042 + aw, 0.0016, abs(r - 0.072)) * smoothstep(0.2, 0.26, abs(fract(turn / 6.2831853 * 26.0) - 0.5) * 1.4);
  c = mix(c, c * vec3(0.84, 0.66, 0.5), sewn * 0.7);

  // Clouds, far ones first, each throwing a soft shade on the cloth behind it.
  vec3 wool = mix(vec3(0.97, 0.965, 0.95), uHorizon * 0.75 + 0.14, 0.34) * mix(vec3(1.0), air, 0.5);
  wool = mix(wool, uTop * 1.6 + uHorizon * 0.25, uDark * 0.85);
  for (int k = 0; k < 3; k++) {
    float f = float(k);
    float id;
    float in_ = felt(a + f * 1.7, e, 13.0 - 3.0 * f, 0.17 + 0.17 * f, 0.09 + 0.045 * f, 80u + uint(k), id);
    float w = fwidth(e) + 0.0009;
    c *= 1.0 - 0.14 * smoothstep(-0.03, 0.0, in_) * step(in_, 0.0);
    float puffy = 0.86 + 0.16 * smoothstep(0.0, 0.05, in_) + fib * 0.12;
    vec3 felt_ = wool * puffy;
    float dash = smoothstep(0.24, 0.3, abs(fract((a * cos(e) * 1.1 + e * 0.9) * 46.0 + id) - 0.5) * 1.3);
    float st = smoothstep(0.0022 + w, 0.0008, abs(in_ - 0.0095)) * dash;
    felt_ = mix(felt_, mix(uTop, uHorizon, 0.35) * 0.92, st * 0.75);
    c = mix(c, felt_, smoothstep(-w, w, in_));
  }

  // Hills on the horizon, one cloth behind another, each in the season that lies that way.
  const vec3 HILL[4] = vec3[](vec3(0.5, 0.72, 0.36), vec3(0.2, 0.48, 0.24), vec3(0.66, 0.34, 0.1), vec3(0.9, 0.93, 1.0));
  int ha; int hb; float hf;
  between(s, ha, hb, hf);
  vec3 cloth = mix(HILL[ha], HILL[hb], hf);
  float lit = dot(uHorizon, vec3(0.34));
  // (The higher the eye, the lower they lie.)
  float e0 = e;
  e += max(cameraPosition.y - 30.0, 0.0) * 0.00062;
  for (int k = 2; k >= 0; k--) {
    float f = float(k);
    float h = 0.012 + (0.022 + 0.032 * f) * ridge(a, f + 1.0);
    float w = fwidth(e) + 0.0006;
    vec3 hill = mix(cloth * lit * (1.0 + 0.1 * fib), uFog * air, 0.58 + 0.13 * f);
    float dash = smoothstep(0.24, 0.32, abs(fract(a * 46.0 + f * 0.4) - 0.5) * 1.3);
    hill = mix(hill, hill * 0.5 + uThread * lit * 0.55, smoothstep(0.0013 + w, 0.0004, abs(h - 0.006 - e)) * dash * 0.6);
    hill = mix(hill, uFog * air, smoothstep(h * 0.75, -0.01, e));
    c = mix(c, hill, smoothstep(h + w, h - w, e));
  }
  c = mix(c, uFog * air, smoothstep(0.0, -0.05, e));
  e = e0;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * The quilt's sky: dyed cloth with a felt sun and clouds sewn on, hills of every season round
 * the horizon (one can see winter lying to the north before flying into it), cross-stitch stars,
 * and northern lights over the winter side.
 */
export class QuiltSky {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...yearUniforms,
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uFog: { value: new THREE.Color() },
        uSunCol: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), this.material);
    this.mesh.frustumCulled = false;
    // After the solid scenery, so it is only painted where there is sky left to fill.
    this.mesh.renderOrder = 1;
    this.mesh.name = 'quilt-sky';
  }

  frame(day: DayCycle): void {
    const u = this.material.uniforms;
    const pal = day.palette;
    u.uTop.value.copy(pal.skyTop);
    u.uHorizon.value.copy(pal.skyHorizon);
    u.uFog.value.copy(pal.fog);
    u.uSunCol.value.copy(pal.sun);
    u.uSunDir.value.copy(day.sunDir);
    yearUniforms.uDark.value = smoothstep(0.35, 1, pal.stars);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
