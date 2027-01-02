import * as THREE from 'three';
import { withRoll } from './bend';
import { HAZE_PARS, paintUniforms } from './paint';
import { RADIUS } from './roll';

/** The water's own colour (the World sets it each frame). */
export const riverUniforms = {
  uWater: { value: new THREE.Color('#1f6fb0') },
};

const vert = /* glsl */ `
attribute float aBank;
varying float vBank;
varying vec3 vFlat;
varying float vFogDepth;
void main() {
  vBank = aBank;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vFlat = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  vFogDepth = gl_Position.w;
}`;

const frag = /* glsl */ `
uniform sampler2D tNoise;
uniform float uTime;
uniform float uDark;
uniform vec3 uWater;
uniform float uAxis;
uniform float fogNear;
uniform float fogFar;
varying float vBank;
varying vec3 vFlat;
varying vec3 vRolled;
varying float vFogDepth;
${HAZE_PARS}
void main() {
  vec3 v = normalize(vRolled);
  vec3 p = cameraPosition + vRolled;
  // Up, wherever round the valley this is: toward the axis.
  vec3 up = normalize(vec3(uAxis - p.x, ${RADIUS.toFixed(3)} - p.y, 0.0));
  vec2 f = vFlat.xz;
  vec2 a = texture2D(tNoise, f / 25.0 + vec2(0.0, uTime * 0.016)).rb;
  vec2 b = texture2D(tNoise, f / 50.0 - vec2(uTime * 0.01, 0.0)).br;
  float calm = 1.0 / (1.0 + vFogDepth * 0.006);
  vec2 r = (a + b - 1.0) * (0.05 + 0.1 * calm);
  vec3 side = normalize(cross(up, vec3(0.0, 0.0, 1.0)));
  vec3 n = normalize(up + side * r.x + vec3(0.0, 0.0, 1.0) * r.y);
  vec3 m = reflect(v, n);
  float face = clamp(dot(-v, n), 0.0, 1.0);
  float fres = 0.05 + 0.6 * pow(1.0 - face, 4.0);
  // What it mirrors: the haze down the valley, or the green land overhead.
  float along = abs(m.z);
  // (Dimmer than it is: a river of plain light leaves nothing to read a title on.)
  vec3 sky = mix(vec3(0.2, 0.36, 0.16) * (0.25 + uHaze), hazeAt(m) * 0.66, smoothstep(0.45, 0.97, along));
  float deep = smoothstep(0.0, -13.0, vBank);
  vec3 c = mix(uWater * 1.5 + vec3(0.03, 0.12, 0.08), uWater, deep);
  c *= 0.86 + 0.3 * a.x;
  c = mix(c, sky, fres);
  // The sun's road along it, and sparks off the ripples.
  float s = max(dot(m, uSunAt), 0.0);
  c += uGlow * (pow(s, 160.0) * 0.4 + pow(s, 20.0) * 0.04);
  float spark = smoothstep(0.66, 0.9, a.x * 0.6 + b.y * 0.6) * calm;
  c += uGlow * spark * (0.06 + 0.2 * pow(s, 5.0));
  // A white hem along the bank.
  float hem = smoothstep(-3.4, -1.6, vBank + 0.9 * sin(uTime * 0.7 + f.x * 0.14 + f.y * 0.17) + (a.y - 0.5) * 3.0);
  c = mix(c, (uHaze + uGlow * 0.25) * 0.95 + 0.06, hem * 0.55);
  c = mix(c, hazeAt(v), smoothstep(fogNear, fogFar, vFogDepth));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export function riverMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: vert,
    fragmentShader: frag,
    fog: true,
  });
  Object.assign(m.uniforms, paintUniforms, riverUniforms);
  return withRoll(m);
}
