import * as THREE from 'three';
import { Config } from '../../core/Config';
import { AIR, airUniforms, WAYS } from './air';
import { REALMS } from './realms';

const SIZE = 3200;

const vert = /* glsl */ `
varying vec3 vAt;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vAt = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

/** One world's water: a stream, the sea, pools that glow, ice. */
const BODY: readonly string[] = [
  /* glsl */ `
  vec3 body = uSea[0] * 0.5 * up;
  float alpha = mix(0.72, 0.97, fres);
  vec3 c = mix(body, sky, 0.18 + 0.72 * fres);`,
  /* glsl */ `
  vec3 body = uSea[1] * up * 0.62;
  float alpha = mix(mix(0.62, 0.2, uTideClear), 0.94, clamp(fres * 1.25 + smoothstep(160.0, 620.0, away) * 0.4, 0.0, 1.0));
  vec3 c = mix(body, sky, 0.1 + 0.74 * fres);
  // A lane of sparks toward the sun.
  float lane = pow(max(dot(normalize(reflect(dir, vec3(0.0, 1.0, 0.0)) * vec3(1.0, 0.35, 1.0)), normalize(uSunTo[1] * vec3(1.0, 0.35, 1.0))), 0.0), 60.0);
  float spark = smoothstep(0.66, 0.8, texture2D(tNoise, vAt.xz * 0.14 + uTime * 0.021).b * 0.5 + texture2D(tNoise, vAt.xz * 0.11 - uTime * 0.017).r * 0.5);
  glint += spark * lane * 1.4 * (1.0 - smoothstep(300.0, 900.0, away));`,
  /* glsl */ `
  float swirl = texture2D(tNoise, vAt.xz * 0.012 + n.xz * 0.6 + uTime * 0.003).b;
  float ring = smoothstep(0.05, 0.0, abs(fract(swirl * 5.0 - uTime * 0.05) - 0.5) - 0.02);
  vec3 body = mix(vec3(0.02, 0.2, 0.32), vec3(0.16, 0.06, 0.4), smoothstep(0.3, 0.7, swirl)) * (0.6 + up);
  vec3 c = mix(body, sky, 0.14 + 0.66 * fres);
  c += vec3(0.1, 0.9, 1.0) * ring * (0.1 + 0.32 * uDark[2]) * (1.0 - smoothstep(150.0, 600.0, away));
  float alpha = mix(0.8, 0.97, fres);`,
  /* glsl */ `
  // Ice: clear dark panes, white along the cracks, snow blown across.
  vec2 w = vAt.xz;
  float crack = abs(texture2D(tNoise, w * 0.011).r - 0.5);
  float crack2 = abs(texture2D(tNoise, w * 0.031 + 0.4).b - 0.5);
  float px = 0.004 + away * 0.00004;
  float lines = max(smoothstep(px, 0.0, crack), 0.6 * smoothstep(px * 1.6, 0.0, crack2)) * (1.0 - smoothstep(200.0, 700.0, away));
  float snow = smoothstep(0.52, 0.66, texture2D(tNoise, w * vec2(0.009, 0.004)).r);
  vec3 body = mix(vec3(0.16, 0.36, 0.5), vec3(0.42, 0.66, 0.78), texture2D(tNoise, w * 0.02).g) * up;
  vec3 c = mix(body, sky, 0.24 + 0.6 * fres);
  c = mix(c, vec3(0.92, 0.96, 1.0) * up, max(lines * 0.8, snow * 0.85));
  glint *= 1.0 - snow;
  float alpha = 1.0;`,
];

const frag = (realm: number): string => /* glsl */ `
varying vec3 vAt;
uniform float uTideClear;
${WAYS}
${AIR}
void main() {
  float first;
  if (worldAt(vAt, first) != ${realm}) discard;
  vec3 v = vAt - cameraPosition;
  float away = length(v);
  vec3 dir = v / away;
  // Two sets of ripples crossing, and a long swell under them; lost in the distance.
  float t = uTime * ${realm === 3 ? '0.0' : '1.0'};
  vec2 a = vAt.xz * 0.045 + vec2(t * 0.011, t * 0.006);
  vec2 b = vAt.xz * 0.019 - vec2(t * 0.004, t * 0.007);
  const float e = 0.006;
  float ha = texture2D(tNoise, a).r, hb = texture2D(tNoise, b).b;
  vec2 g = vec2(texture2D(tNoise, a + vec2(e, 0.0)).r - ha, texture2D(tNoise, a + vec2(0.0, e)).r - ha)
    + 1.3 * vec2(texture2D(tNoise, b + vec2(e, 0.0)).b - hb, texture2D(tNoise, b + vec2(0.0, e)).b - hb);
  float calm = ${realm === 3 ? '0.25' : '2.6'} / (1.0 + away * 0.006);
  vec3 n = normalize(vec3(-g.x * calm, 1.0, -g.y * calm));
  float fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(-dir, n), 0.0, 1.0), 4.2);
  vec3 r = reflect(dir, n);
  r.y = abs(r.y);
  vec3 sky = skyIn(${realm}, r);
  vec3 up = lightIn(${realm}, vec3(0.0, 1.0, 0.0), 1.0);
  float glint = pow(max(dot(r, uSunTo[${realm}]), 0.0), 260.0) * 2.2;
  ${BODY[realm]}
  c += uSunLight[${realm}] * glint * (1.0 - 0.5 * uDark[${realm}]);
  c = through(c, ${realm}, vAt, first);
  gl_FragColor = vec4(c, alpha);
  #include <colorspace_fragment>
}`;

/** The water of all four worlds: a sheet each, at the same height, seen only in its own. */
export class Seas {
  readonly group = new THREE.Group();
  readonly sheets: THREE.Mesh[] = [];

  constructor() {
    const g = new THREE.PlaneGeometry(SIZE, SIZE, 8, 8).rotateX(-Math.PI / 2);
    for (let r = 0; r < REALMS; r++) {
      const mesh = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          uniforms: airUniforms,
          vertexShader: vert,
          fragmentShader: frag(r),
          transparent: true,
          depthWrite: true,
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.name = `gates-sea-${r}`;
      this.sheets.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Follows the eye; only the worlds that show (`seen`, as bits) are drawn. */
  update(x: number, z: number, seen: number): void {
    for (let r = 0; r < REALMS; r++) {
      const s = this.sheets[r];
      s.visible = (seen & (1 << r)) !== 0;
      s.position.set(x, Config.world.waterLevel, z);
    }
  }

  dispose(): void {
    this.sheets[0].geometry.dispose();
    for (const s of this.sheets) (s.material as THREE.Material).dispose();
  }
}
