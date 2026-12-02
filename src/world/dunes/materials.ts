import * as THREE from 'three';
import { getToonGradient } from '../Terrain';
import { withMist } from '../Mist';

/** Seconds, shared by the Dune Sea's moving things (set in DuneWorld.frame). */
export const duneTime = { value: 0 };

/**
 * Camels walking: a pace (the two legs of a side swing together, the sides opposite), each leg
 * swinging from the hip by `aLeg.y` and lifting its foot on the way forward, the body rising
 * and falling twice a stride. Each camel's phase comes from where it stands, so a caravan's
 * line ripples rather than marching in step.
 */
export function camelMaterial(): THREE.MeshToonMaterial {
  const m = withMist(
    new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
  );
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uDuneTime = duneTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aLeg;\nuniform float uDuneTime;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  // A stride every 1.6 s at a walk (a camel's long, rolling pace). The phase drifts only a
  // little with position (the camels move), enough that neighbours are out of step.
  float cPh = uDuneTime * 3.93 + instanceMatrix[3].x * 0.09 + instanceMatrix[3].z * 0.07;
  float cLeg = cPh + aLeg.x * 3.14159;
  transformed.z += sin(cLeg) * 0.42 * aLeg.y;
  transformed.y += max(cos(cLeg), 0.0) * 0.14 * aLeg.y;
  transformed.y += (1.0 - step(0.001, aLeg.y)) * sin(cPh * 2.0) * 0.05;
#endif`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|dunecamel`;
  return m;
}
