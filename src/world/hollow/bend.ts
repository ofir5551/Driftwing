import * as THREE from 'three';
import { Config } from '../../core/Config';
import { AROUND, RADIUS } from './roll';

/**
 * Rolling the flat land into a tube, at the very end of every vertex shader. Lights, shadows and
 * normals are all reckoned on the flat (which is also right for a valley lit from its own axis:
 * the sun stands at one height over every part of it), and then the finished vertex is bent.
 */
export const rollUniforms = {
  /** The sheet's lowest line (flat x), and 1 while this level is flown (0: nothing is bent). */
  uRoll: { value: new THREE.Vector2() },
  /** m from the eye: where the bend begins, where it is whole, and the far plane's. */
  uRollNear: { value: new THREE.Vector3(40, 150, 1000) },
};

/** GLSL: the same sums as `roll.ts`'s `bend`. */
export const ROLL_PARS = /* glsl */ `
uniform vec2 uRoll;
uniform vec3 uRollNear;
vec3 rollUp(vec3 p, vec3 eye) {
  const float R = ${RADIUS.toFixed(4)};
  const float C = ${AROUND.toFixed(1)};
  float dx = p.x - uRoll.x;
  dx -= C * floor(dx / C + 0.5);
  float r = R - p.y;
  vec3 flat_ = vec3(uRoll.x + dx, p.yz);
  vec3 round_ = vec3(uRoll.x + r * sin(dx / R), R - r * cos(dx / R), p.z);
  return mix(flat_, round_, smoothstep(uRollNear.x, uRollNear.y, distance(flat_, eye)));
}`;

const MAIN = /void\s+main\s*\(\s*\)\s*\{/;

/**
 * Bends whatever a material draws. Works on any of them, built in or the game's own, whatever
 * other patches it carries: its own main is left to run, and the place it put the vertex at is
 * read back from the clip space it wrote.
 */
export function withRoll<T extends THREE.Material>(m: T): T {
  if (m.userData.rolled) return m;
  m.userData.rolled = true;
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  const points = (m as unknown as THREE.PointsMaterial).isPointsMaterial === true;
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, rollUniforms);
    if (!MAIN.test(shader.vertexShader)) return;
    // (For a shader that wants to know which way it is looked at, once all is bent.)
    const seen = shader.fragmentShader.includes('vRolled');
    const sized = points || shader.vertexShader.includes('gl_PointSize');
    shader.vertexShader = `${shader.vertexShader.replace(MAIN, `${seen ? 'varying vec3 vRolled;\n' : ''}${ROLL_PARS}\nvoid rollInner() {`)}
void main() {
  rollInner();
  if (uRoll.y > 0.5) {
    float was = gl_Position.w;
    vec3 v = vec3(gl_Position.x / projectionMatrix[0][0], gl_Position.y / projectionMatrix[1][1], -was);
    vec3 p = transpose(mat3(viewMatrix)) * v + cameraPosition;
    p = rollUp(p, cameraPosition) - cameraPosition;
    ${seen ? 'vRolled = p;' : ''}
    v = mat3(viewMatrix) * p;
    // (Beyond the far plane a thing is drawn just inside it, smaller: the picture is the same.)
    v *= min(1.0, uRollNear.z / max(length(v), 1.0));
    gl_Position = projectionMatrix * vec4(v, 1.0);
    ${sized ? 'gl_PointSize = clamp(gl_PointSize * was / max(gl_Position.w, 0.1), 0.0, 96.0);' : ''}
#ifdef USE_FOG
    vFogDepth = length(v);
#endif
  }
}`;
  };
  m.customProgramCacheKey = () => `${prevKey()}|roll`;
  m.needsUpdate = true;
  return m;
}

const visit = (o: THREE.Object3D): void => {
  const mat = (o as THREE.Mesh).material;
  if (!mat) return;
  if (Array.isArray(mat)) for (const m of mat) withRoll(m);
  else if (mat.userData.unrolled) return;
  else if (!mat.userData.rolled) withRoll(mat);
  // (Where three thinks it is says nothing of where it is drawn.)
  o.frustumCulled = false;
};

/** Bends everything under `o` (materials already bent, or marked `unrolled`, are passed by). */
export function rollAll(o: THREE.Object3D): void {
  o.traverse(visit);
}

export function setRoll(axis: number, far: number): void {
  rollUniforms.uRoll.value.set(axis, 1);
  rollUniforms.uRollNear.value.set(Config.hollow.bendNear, Config.hollow.bendFar, far);
}

/** Flat again (another level). */
export function unroll(): void {
  rollUniforms.uRoll.value.set(0, 0);
}
