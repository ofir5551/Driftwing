import * as THREE from 'three';

/**
 * Scenery that grows out of the ground at the edge of its reach: an instance stands at full
 * height nearer the eye than `range.x`, has sunk into its foot by `range.y`, and is anywhere
 * between in the band. The size comes from the eye's distance each frame, not from the refill
 * that put the instance in the buffer, so nothing appears or vanishes when the buffers refill,
 * as long as they hold instances a little past `range.y` (a refill's worth of flight).
 *
 * Returns the same material; a patch it already has still runs first.
 */
export function withRise<T extends THREE.Material>(m: T, range: THREE.Vector2): T {
  const own = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = own ? m.customProgramCacheKey() : '';
  const uRise = { value: range };
  m.onBeforeCompile = (shader, renderer) => {
    if (own) prev(shader, renderer);
    shader.uniforms.uRise = uRise;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uRise;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  transformed *= 1.0 - smoothstep(uRise.x, uRise.y, distance(instanceMatrix[3].xz, cameraPosition.xz));
#endif`,
      );
  };
  m.customProgramCacheKey = () => prevKey + '|rise';
  return m;
}
