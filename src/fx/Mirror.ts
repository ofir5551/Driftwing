import * as THREE from 'three';

/**
 * Layer of everything a mirror reflects (the sky, clouds, the bird and a level's big shapes).
 * Opt-in, so the reflection pass draws a handful of meshes, not the whole scene: grass, small
 * props and the water itself stay out of it. Layer 1 is the sun-shadow casters'.
 */
export const MIRROR_LAYER = 2;

/**
 * Shared with the water's shader (as `mistUniforms` is): the reflection, how to project a world
 * point into it, and how strong it is (0 = no mirror, the painted water).
 */
export const mirrorUniforms = {
  tMirror: { value: null as THREE.Texture | null },
  uMirrorMatrix: { value: new THREE.Matrix4() },
  uMirror: { value: 0 },
};

/**
 * Opt an object and everything under it into the reflection: what the main camera draws, but
 * not shadow-only proxies (on their own layer) nor contact shadows (blobs on the ground, which
 * the mirror would show floating under the land).
 */
export function reflectInMirror(o: THREE.Object3D): void {
  o.traverse((c) => {
    if (c.layers.isEnabled(0) && c.name !== 'contact-shadows') c.layers.enable(MIRROR_LAYER);
  });
}

const normal = new THREE.Vector3(0, 1, 0);
const planePoint = new THREE.Vector3();
const camPos = new THREE.Vector3();
const view = new THREE.Vector3();
const rot = new THREE.Matrix4();
const look = new THREE.Vector3();
const target = new THREE.Vector3();
const size = new THREE.Vector2();
/** The clip plane's constant when it should keep everything (the main pass). */
const KEEP_ALL = 1e6;

/**
 * A planar mirror at a fixed height (a flooded salt flat): the camera reflected below the plane
 * renders the mirror layer into a low-resolution target, which the water samples through
 * `mirrorUniforms`. The maths is three's Reflector, minus its oblique clip: below the plane
 * there is only the flat ground, whose up-facing triangles are back faces from the mirrored
 * camera, so nothing needs clipping (and the sky, pinned to the far plane, keeps a sane depth).
 */
export class Mirror {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly texMatrix = mirrorUniforms.uMirrorMatrix.value;
  /** Keeps what stands above the floor (points with y - floor >= 0) during the pass. */
  private readonly clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), KEEP_ALL);
  /**
   * The renderer's clipping planes while a mirror level is on (`setActive`): always this one
   * plane, so no material's program changes between the passes (a different plane count
   * swaps every shader program twice a frame); outside the pass it keeps everything.
   */
  private readonly planes = [this.clip];

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    // HDR like the composer's targets, so reflected wisps and lanterns still bloom.
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
    this.camera.layers.set(MIRROR_LAYER);
    this.camera.matrixAutoUpdate = true;
  }

  /**
   * Aim the mirrored eye: `camera` reflected in the plane y = `height`. Returns that camera (the
   * caller updates anything that follows the eye, the sky dome, before `draw`), or null when
   * the eye is under the plane and the last image is kept.
   */
  aim(camera: THREE.PerspectiveCamera, height: number): THREE.PerspectiveCamera | null {
    planePoint.set(camera.position.x, height, camera.position.z);
    camPos.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(planePoint, camPos);
    if (view.dot(normal) > 0) return null;
    view.reflect(normal).negate().add(planePoint);
    rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    target.subVectors(planePoint, look).reflect(normal).negate().add(planePoint);

    const vc = this.camera;
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
    vc.lookAt(target);
    vc.near = camera.near;
    vc.far = camera.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    vc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

    // World point -> the target's texture coordinates (projective: texture2DProj).
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    return vc;
  }

  /** Render the mirror layer from the aimed eye at `scale` of the drawing buffer. */
  /**
   * `floor`: nothing lower than this is reflected. Ground that only just clears the water (a
   * rim of dry salt a hand high) is a sliver between the planes; seen from the mirrored eye its
   * gentle triangles flip between front and back faces as the eye moves, so its reflection
   * flickered in stair-stepped bands along every shore. It is too low to see in a mirror anyway.
   * Built-in materials clip; the sky and clouds (shader materials) never do. Needs `setActive`.
   */
  draw(scene: THREE.Scene, scale: number, floor: number): void {
    const r = this.renderer;
    r.getDrawingBufferSize(size);
    const w = Math.max(16, Math.round(size.x * scale));
    const h = Math.max(16, Math.round(size.y * scale));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    mirrorUniforms.tMirror.value = this.target.texture;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.clear();
    this.clip.constant = -floor;
    r.render(scene, this.camera);
    this.clip.constant = KEEP_ALL;
    r.setRenderTarget(prev);
  }

  /** A mirror level began (true) or ended: give the renderer its clip plane, or none. */
  setActive(on: boolean): void {
    this.clip.constant = KEEP_ALL;
    this.renderer.clippingPlanes = on ? this.planes : [];
  }

  dispose(): void {
    this.target.dispose();
  }
}
