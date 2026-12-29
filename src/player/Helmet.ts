import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getToonGradient } from '../world/Terrain';
import { colored } from '../world/Trees';
import type { BirdShape } from './BirdShape';

/** The helmet's size over the skull's, and how far (m) its glass clears the bill's tip. */
const SIZE = 1.78;
const BILL_ROOM = 0.045;

const BRASS = '#e2a548';
const COPPER = '#c8743c';
const RIVET = '#ffdc94';
const RUBBER = '#4a3f4c';

/**
 * An old brass diving helmet, cut to fit any bird's head: a riveted shell behind, a big round
 * window in front drawn out over the bill, a porthole at each eye, a collar, the valve its
 * breath bubbles from, and a lamp on top (lit by the sea's gloom). Built in the head's frame,
 * so it turns with the head. From the chase camera the shell, valve and lamp are what shows.
 */
export class Helmet {
  readonly group = new THREE.Group();
  private readonly lampMat = new THREE.MeshBasicMaterial({ color: '#fff0c8' });
  private readonly materials: THREE.Material[] = [this.lampMat];

  constructor(head: BirdShape['head']) {
    const R = head.skull.r * SIZE;
    const tip = head.bill.pos[2] + head.bill.length / 2 - head.skull.z + BILL_ROOM;
    /** Where the shell ends and the window begins. */
    const rim = R * 0.36;
    const rimR = Math.sqrt(R * R - rim * rim);
    const long = Math.max(tip - rim, R * 0.72);

    const metal: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, color: string): void => {
      metal.push(colored(g, color));
    };
    // The shell: a sphere cut off at the window's rim (its pole turned to face back).
    const cut = Math.acos(-rim / R);
    const shell = new THREE.SphereGeometry(R, 26, 16, 0, Math.PI * 2, 0, cut).rotateX(-Math.PI / 2);
    // Seams over the crown and round the middle, as the old ones were hammered from plates.
    const smoothShell = keepSmooth(shell, BRASS);
    add(
      new THREE.TorusGeometry(R * 1.005, R * 0.035, 5, 30, Math.PI * 1.1).rotateY(Math.PI / 2),
      COPPER,
    );
    // The window's frame, with bolts round it.
    add(new THREE.TorusGeometry(rimR, R * 0.11, 7, 28).translate(0, 0, rim), COPPER);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.3;
      const g = new THREE.IcosahedronGeometry(R * 0.075, 0);
      add(g.translate(Math.cos(a) * rimR * 1.07, Math.sin(a) * rimR * 1.07, rim - R * 0.03), RIVET);
    }
    // Rivets in two rings over the back.
    for (const [polar, n] of [
      [0.62, 7],
      [1.22, 12],
    ])
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const s = Math.sin(polar) * R;
        const g = new THREE.IcosahedronGeometry(R * 0.05, 0);
        add(g.translate(Math.cos(a) * s, Math.sin(a) * s, -Math.cos(polar) * R), RIVET);
      }
    // The breathing valve at the back, a little to one side, and its wheel.
    const valve = new THREE.CylinderGeometry(R * 0.15, R * 0.19, R * 0.3, 9).rotateX(Math.PI / 2);
    add(valve.translate(R * 0.3, R * 0.28, -R * 0.98), COPPER);
    const wheel = new THREE.TorusGeometry(R * 0.17, R * 0.045, 5, 10);
    add(wheel.translate(R * 0.3, R * 0.28, -R * 1.14), RIVET);
    // A porthole at each eye.
    const glass: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const at = (g: THREE.BufferGeometry, out: number): THREE.BufferGeometry =>
        g.rotateY((s * Math.PI) / 2).translate(s * out, R * 0.1, -R * 0.12);
      add(at(new THREE.TorusGeometry(R * 0.36, R * 0.085, 6, 16), R * 0.93), COPPER);
      glass.push(
        at(
          new THREE.SphereGeometry(R * 0.36, 12, 5, 0, Math.PI * 2, 0, 1.2)
            .rotateX(Math.PI / 2)
            .scale(1, 1, 0.45),
          R * 0.88,
        ),
      );
    }
    // The collar it sits on: a ring of metal over one of rubber, tipped back along the neck.
    const collar = (r: number, tube: number, down: number, color: string): void =>
      add(
        new THREE.TorusGeometry(r, tube, 7, 24)
          .rotateX(Math.PI / 2 + 0.72)
          .translate(0, -R * down, -R * down * 0.88),
        color,
      );
    collar(R * 0.68, R * 0.15, 0.6, COPPER);
    collar(R * 0.62, R * 0.14, 0.76, RUBBER);
    // The lamp on its crown.
    const lamp = new THREE.CylinderGeometry(R * 0.2, R * 0.15, R * 0.36, 10).rotateX(Math.PI / 2);
    add(lamp.translate(0, R * 1.2, R * 0.1), COPPER);
    add(new THREE.BoxGeometry(R * 0.1, R * 0.3, R * 0.14).translate(0, R * 1.02, R * 0.04), BRASS);
    const lens = new THREE.SphereGeometry(R * 0.18, 10, 6).scale(1, 1, 0.5);
    lens.translate(0, R * 1.2, R * 0.29);

    const brass = new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: getToonGradient(),
    });
    brass.onBeforeCompile = polish;
    const body = new THREE.Mesh(mergeGeometries([smoothShell, ...metal])!, brass);
    const window = new THREE.SphereGeometry(rimR, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    window
      .rotateX(Math.PI / 2)
      .scale(1, 1, long / rimR)
      .translate(0, 0, rim);
    window.computeVertexNormals();
    const pane = glassMaterial();
    const panes = new THREE.Mesh(mergeGeometries([window, ...glass])!, pane);
    panes.renderOrder = 3;
    this.materials.push(brass, pane);
    this.group.add(body, panes, new THREE.Mesh(lens, this.lampMat));
    this.group.position.z = head.skull.z;
    this.group.traverse((o) => (o.castShadow = o !== panes));
  }

  /** 0..1: how far the lamp is lit. */
  set lit(k: number) {
    this.lampMat.color.set('#ffe9b8').multiplyScalar(0.75 + 3.2 * k);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}

/** Paint a primitive one colour, keeping its smooth normals. */
function keepSmooth(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const ng = g.toNonIndexed();
  const c = new THREE.Color(color);
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

/** Polished metal, painterly: one soft highlight from above and a bright edge, its own shade lifted. */
function polish(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <emissivemap_fragment>',
    /* glsl */ `#include <emissivemap_fragment>
{
  vec3 hv = normalize(vViewPosition);
  vec3 up = normalize((viewMatrix * vec4(0.25, 1.0, -0.1, 0.0)).xyz);
  float shine = pow(max(dot(normalize(normal), normalize(up + hv)), 0.0), 26.0);
  float edge = pow(1.0 - max(dot(normalize(normal), hv), 0.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * (0.16 + 0.35 * edge) + vec3(1.0, 0.9, 0.68) * shine * 0.6;
}`,
  );
}

/** Clear thick glass: seen at its edges, and in one curved gleam. */
function glassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalMatrix * normal;
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  if (dot(n, v) < 0.0) n = -n;
  float edge = pow(1.0 - max(dot(n, v), 0.0), 2.2);
  float gleam = smoothstep(0.9, 0.97, dot(n, normalize(vec3(-0.45, 0.75, 0.55))));
  vec3 col = mix(vec3(0.42, 0.78, 0.86), vec3(0.9, 1.0, 1.0), edge);
  gl_FragColor = vec4(col + gleam * 0.5, 0.1 + 0.55 * edge + 0.6 * gleam);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
