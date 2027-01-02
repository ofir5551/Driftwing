import * as THREE from 'three';
import { HAZE_PARS, paintUniforms } from './paint';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position * 10.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
uniform sampler2D tNoise;
uniform float uTime;
uniform float uDark;
varying vec3 vDir;
${HAZE_PARS}
float cell(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = hazeAt(d);
  // The sun, a bead on the same thread as the pearls; after dark the moon takes its place.
  float r = acos(clamp(dot(d, uSunAt), -1.0, 1.0));
  float aw = fwidth(r) + 0.001;
  float disc = smoothstep(0.03 + aw, 0.03 - aw, r);
  vec3 side = normalize(vec3(d.xy - uSunAt.xy, 0.0) + 1e-5);
  float ray = texture2D(tNoise, vec2(atan(side.x, side.y) * 0.9549 + uTime * 0.004, 0.3)).r;
  c += uGlow * (0.22 * exp(-r * 18.0) + 0.05 * exp(-r * 5.0) * (0.3 + ray)) * (1.0 - 0.55 * uDark);
  vec2 f = (d.xy - uSunAt.xy) / 0.03;
  float seas = texture2D(tNoise, f * 0.11 + 0.4).r;
  vec3 moon = vec3(0.92, 0.94, 1.0) * (0.95 - 0.5 * smoothstep(0.45, 0.75, seas));
  c = mix(c, mix(uGlow * 2.0 + 0.3, moon * 1.25, uDark), disc);
  // Stars where the valley opens, at either end.
  if (uDark > 0.02) {
    vec2 g = d.xy * 90.0 + step(0.0, d.z) * 41.0;
    vec2 id = floor(g);
    float h = cell(id);
    vec2 o = fract(g) - 0.5 - (vec2(cell(id + 7.0), cell(id + 19.0)) - 0.5) * 0.7;
    float s = smoothstep(0.12, 0.0, length(o)) * step(h, 0.3);
    c += vec3(0.95, 0.97, 1.0) * s * uDark * (0.6 + 0.5 * sin(uTime * (1.0 + h * 5.0) + h * 60.0)) * (1.0 - disc);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** The light at the ends of the valley: all the sky there is. */
export class HollowSky {
  readonly mesh: THREE.Mesh;

  constructor() {
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    Object.assign(m.uniforms, paintUniforms);
    m.userData.unrolled = true;
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'hollow-sky';
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
