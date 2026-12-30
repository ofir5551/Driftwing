import * as THREE from 'three';

/**
 * Living light: the marks that glow on a bird under the sea, like a lanternfish's. Rows of dots
 * along the wings and the back, a fine line down each long feather, and a brighter band that runs
 * out from the body at every stroke. Painted per pixel from a small attribute on the bird's own
 * geometry, so they move with every feather and any species can wear them.
 */

/** What a part's marks are (`aMark.x`). */
export const MARK = { feather: 1, wing: 2, back: 3 } as const;

/**
 * Writes `aMark`: (kind, along, across, how far out from the body 0..1) for every vertex of a
 * part. `along` and `across` are in m, so the dots come out round.
 */
export function mark(
  g: THREE.BufferGeometry,
  kind: number,
  at: (x: number, y: number, z: number) => readonly [number, number, number],
): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const out = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const [a, b, w] = at(pos.getX(i), pos.getY(i), pos.getZ(i));
    out.set([kind, a, b, w], i * 4);
  }
  g.setAttribute('aMark', new THREE.BufferAttribute(out, 4));
  return g;
}

export interface LiveUniforms {
  /** Strength (0: none, and nothing is spent on them). */
  readonly uLive: { value: number };
  /** Where the stroke's bright band is, body to wingtip 0..1 (past 1.5: gone). */
  readonly uLiveBand: { value: number };
  readonly uLiveTime: { value: number };
}

export const liveUniforms = (): LiveUniforms => ({
  uLive: { value: 0 },
  uLiveBand: { value: 9 },
  uLiveTime: { value: 0 },
});

/** Patches a feather material to glow where its geometry is marked. */
export function living(
  shader: THREE.WebGLProgramParametersWithUniforms,
  uniforms: LiveUniforms,
): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aMark;\nvarying vec4 vMark;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = aMark;');
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec4 vMark;
uniform float uLive;
uniform float uLiveBand;
uniform float uLiveTime;
// Round dots, one every \`gap\` m along a row; a soft halo round each.
float liveDots(float along, float across, float gap, float r) {
  float x = (fract(along / gap) - 0.5) * gap;
  float d = length(vec2(x, across));
  return smoothstep(r, r * 0.45, d) + 0.22 * exp(-d * d / (r * r * 5.0));
}`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
if (uLive > 0.0 && vMark.x > 0.5) {
  float m = 0.0;
  if (vMark.x < 1.5) {
    // A long feather: its shaft, thinning out from the root.
    float line = exp(-vMark.z * vMark.z / 0.00009) + 0.1 * exp(-vMark.z * vMark.z / 0.0006);
    m = line * smoothstep(0.1, 0.5, vMark.y) * smoothstep(0.98, 0.9, vMark.y) * 0.34;
  } else if (vMark.x < 2.5) {
    // The wing: a row of dots along it, a finer one behind.
    m = liveDots(vMark.y, vMark.z + 0.075, 0.085, 0.0135);
    m += 0.7 * liveDots(vMark.y + 0.042, vMark.z + 0.135, 0.085, 0.0085);
  } else {
    // The back: two rows running down to the tail.
    m = liveDots(vMark.y, vMark.z - 0.052, 0.075, 0.012);
  }
  // A slow breath over all of it, and the stroke's band running out.
  float breath = 0.82 + 0.18 * sin(uLiveTime * 1.1 - vMark.w * 3.0);
  float band = vMark.w - uLiveBand;
  float run = exp(-band * band / 0.03);
  vec3 hue = mix(vec3(0.05, 0.85, 1.0), vec3(0.42, 0.34, 1.0), smoothstep(0.35, 1.0, vMark.w));
  totalEmissiveRadiance += hue * m * uLive * (breath + 0.8 * run);
  // The feathers themselves catch a little of it as the band goes by.
  totalEmissiveRadiance += diffuseColor.rgb * hue * run * uLive * 0.16;
}`,
    );
}
