import * as THREE from 'three';
import type { DayCycle } from '../DayCycle';
import { PAINT_PARS, paintUniforms } from './paint';

const vert = /* glsl */ `
attribute vec3 aRib; // streamer / streamers, height fraction, across (0..1)
uniform float uTime;
varying vec3 vRib;
varying vec2 vFoot;
#include <fog_pars_vertex>
void main() {
  vRib = aRib;
  vFoot = modelMatrix[3].xz;
  float spin = uTime * 0.9;
  // It flutters as it winds up, more at the loose top.
  float wave = sin(aRib.y * 34.0 - uTime * 5.0 + aRib.x * 20.0) * (0.02 + 0.05 * aRib.y);
  float c = cos(spin + wave), s = sin(spin + wave);
  vec3 p = vec3(position.x * c + position.z * s, position.y, -position.x * s + position.z * c);
  p.xz *= 1.0 + 0.6 * wave;
  p.y += (aRib.z - 0.5) * 0.024; // broader than the wind's streaks: it is paper
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const frag = /* glsl */ `
uniform float uTime;
uniform vec3 uLight;
varying vec3 vRib;
varying vec2 vFoot;
#include <fog_pars_fragment>
${PAINT_PARS}
void main() {
  float h = vRib.y;
  float x = abs(vRib.z - 0.5) * 2.0;
  // Lengths of streamer racing up the column, each with a swallowtail behind and a point ahead.
  float d = fract(h * 2.5 - uTime * 0.55 + vRib.x * 1.7);
  float tail = 0.1 + 0.05 * (1.0 - x);
  float nose = 0.7 - 0.06 * x;
  // They unroll from the foot and run out to a thread at the top.
  float wide = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.72, 1.0, h));
  if (d < tail || d > nose || x > wide) discard;
  vec4 lay = paintMap(vFoot);
  vec3 pig = lay.rgb / max(lay.a, 0.004);
  float wet = smoothstep(0.35, 0.6, lay.a);
  vec3 face = vec3(1.0, 0.985, 0.95);
  vec3 back = mix(vec3(0.16, 0.55, 0.62), inPaint(pig, vec3(1.0, 0.5, 0.0)), wet);
  face = mix(face, inPaint(pig, vec3(1.0, 0.1, 0.45)), wet);
  // Pleats across it, and a printed edge.
  float fine = 1.0 - smoothstep(0.1, 0.4, fwidth(h * 70.0));
  float pleat = 0.95 + (step(0.5, fract(h * 70.0)) - 0.5) * 0.1 * fine;
  vec3 c = gl_FrontFacing ? back : mix(face, back, step(0.7, x) * 0.85 * fine);
  gl_FragColor = vec4(c * uLight * pleat, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/**
 * What the valley's updrafts are drawn in: paper streamers winding up the column, white inside
 * and coloured outside, so they flash as they turn. The shared wind streaks are light added to
 * the scene, and light added to white paper is nothing at all.
 */
export function streamerMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...paintUniforms,
      uTime: { value: 0 },
      uLight: { value: new THREE.Color(1, 1, 1) },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.DoubleSide,
    fog: true,
  });
}

/** Lit evenly by the sky and the sun, as a turning strip is. */
export function lightStreamers(m: THREE.ShaderMaterial, day: DayCycle): void {
  const p = day.palette;
  const c = m.uniforms.uLight.value as THREE.Color;
  c.copy(p.hemiSky).multiplyScalar(p.hemiIntensity * 0.24);
  c.r += p.sun.r * p.sunIntensity * 0.16;
  c.g += p.sun.g * p.sunIntensity * 0.16;
  c.b += p.sun.b * p.sunIntensity * 0.16;
}
