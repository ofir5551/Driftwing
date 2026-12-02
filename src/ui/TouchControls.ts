import { Config } from '../core/Config';
import { Flick, TapFlap, type Dir } from '../core/Gestures';
import { clamp } from '../core/math';
import type { TouchSteer } from '../core/Settings';
import { ArrowClusters, SIDE_ARROWS } from './ArrowClusters';
import { BoostButton } from './BoostButton';
import { DirectionPad, type SteerHandlers } from './DirectionPad';

/**
 * Touch: drag anywhere to steer, relative to where the finger went down (a floating stick).
 * Works in portrait and landscape because nothing is anchored to a fixed stick position.
 * It is one-handed: quick taps of that same finger flap, and tapping in a rhythm keeps boosting
 * (see TapFlap), so there is no button to find and nothing covers the view. Other fingers are
 * ignored. A fast flick of the steering finger is a trick gesture (see Gestures). The Steering setting can swap all of this for on-screen
 * buttons, a D-pad (DirectionPad), side arrows (ArrowClusters) or split, two D-pads (the left
 * one without a right turn, the right one without a left, one in use at a time), plus a Boost
 * button; touches elsewhere then do nothing.
 */
export class TouchControls {
  steerX = 0;
  steerY = 0;
  /** Held flap (Boost button), or a flap too quick for the 60 Hz step to see (latched). */
  get flap(): boolean {
    const f = this.held || this.tap;
    this.tap = false;
    return f;
  }
  private held = false;
  private tap = false;
  private readonly flicker = new Flick();
  private readonly tapper = new TapFlap();
  private trick: Dir | null = null;
  /** Direction of a trick gesture (flick or arrow double tap) since the last call (consumed). */
  takeTrick(): Dir | null {
    const f = this.trick;
    this.trick = null;
    return f;
  }
  /** True while the steering finger is down. */
  get steering(): boolean {
    return this.steerId !== null;
  }
  /** True once any touch has been seen: switches hints/UI to touch mode. */
  active = false;
  private steerId: number | null = null;
  private ox = 0;
  private oy = 0;
  private readonly ring: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly pad: DirectionPad;
  private readonly arrows: ArrowClusters;
  private readonly split: DirectionPad[];
  private readonly boost: BoostButton;
  private scheme: TouchSteer = 'drag';
  private shown = false;

  constructor(surface: HTMLElement, ui: HTMLElement) {
    this.ring = document.createElement('div');
    this.ring.className = 'touch-ring';
    this.knob = document.createElement('div');
    this.knob.className = 'touch-knob';
    this.ring.appendChild(this.knob);
    ui.appendChild(this.ring);
    const buttons: SteerHandlers = {
      steer: (x, y) => {
        this.steerX = x;
        this.steerY = y;
      },
      trick: (dir) => (this.trick = dir),
    };
    this.pad = new DirectionPad(ui, buttons);
    this.arrows = new ArrowClusters(ui, SIDE_ARROWS, buttons);
    // Split: one pad at a time. While a thumb holds one, the other ignores touches (and dims), so
    // the held pad alone steers and turning left and right can never mix.
    this.split = [];
    const other = (i: number) => this.split[1 - i];
    this.split.push(
      new DirectionPad(ui, buttons, {
        cls: 'split-left',
        without: 'right',
        accept: () => !other(0).held,
      }),
      new DirectionPad(ui, buttons, {
        cls: 'split-right',
        without: 'left',
        accept: () => !other(1).held,
      }),
    );
    this.boost = new BoostButton(ui, (down) => this.setFlap(down));

    surface.addEventListener(
      'touchstart',
      (e) => {
        this.setActive();
        e.preventDefault();
        if (this.scheme !== 'drag') return;
        for (const t of Array.from(e.changedTouches)) {
          // One finger: while it is down, other touches do nothing.
          if (this.steerId === null) {
            this.steerId = t.identifier;
            if (this.tapper.down(t.clientX, t.clientY, e.timeStamp / 1000)) this.pulseFlap();
            this.ox = t.clientX;
            this.oy = t.clientY;
            this.flicker.start(t.clientX, t.clientY, e.timeStamp / 1000);
            this.ring.style.transform = `translate3d(${t.clientX}px, ${t.clientY}px, 0)`;
            this.ring.classList.add('show');
            this.knob.style.transform = '';
          }
        }
      },
      { passive: false },
    );
    surface.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier !== this.steerId) continue;
          this.tapper.move(t.clientX, t.clientY);
          this.trick = this.flicker.move(t.clientX, t.clientY, e.timeStamp / 1000) ?? this.trick;
          const r = Config.input.touchRadius;
          let dx = (t.clientX - this.ox) / r;
          let dy = (t.clientY - this.oy) / r;
          const len = Math.hypot(dx, dy);
          if (len > 1) {
            // Drag past the rim: drag the origin along so reversing direction is instant.
            this.ox = t.clientX - (dx / len) * r;
            this.oy = t.clientY - (dy / len) * r;
            this.ring.style.transform = `translate3d(${this.ox}px, ${this.oy}px, 0)`;
            dx /= len;
            dy /= len;
          }
          this.steerX = clamp(dx, -1, 1);
          this.steerY = clamp(-dy, -1, 1);
          this.knob.style.transform = `translate3d(${dx * 28}px, ${dy * 28}px, 0)`;
        }
        e.preventDefault();
      },
      { passive: false },
    );
    const end = (e: TouchEvent, lifted: boolean) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== this.steerId) continue;
        // A cancelled touch (the system took it) never flaps.
        if (this.tapper.up(e.timeStamp / 1000) && lifted) this.pulseFlap();
        this.releaseSteer();
      }
    };
    surface.addEventListener('touchend', (e) => end(e, true));
    surface.addEventListener('touchcancel', (e) => end(e, false));
    if (matchMedia('(pointer: coarse)').matches) this.setActive();
  }

  private releaseSteer(): void {
    this.steerId = null;
    this.steerX = 0;
    this.steerY = 0;
    this.ring.classList.remove('show');
  }

  private setFlap(down: boolean): void {
    if (down) this.pulseFlap();
    this.held = down;
  }

  /** One flap, latched until the next step reads it. */
  private pulseFlap(): void {
    this.tap = true;
    navigator.vibrate?.(8); // a faint tick where supported (Android); ignored elsewhere
  }

  private setActive(): void {
    if (this.active) return;
    this.active = true;
    document.body.classList.add('touch');
  }

  /** Drag or on-screen steering (the Steering setting). Switching lets go of anything held. */
  setScheme(s: TouchSteer): void {
    if (s === this.scheme) return;
    this.scheme = s;
    document.body.classList.toggle('steer-dpad', s === 'dpad');
    document.body.classList.toggle('steer-arrows', s === 'arrows');
    document.body.classList.toggle('steer-split', s === 'split');
    this.releaseSteer();
    this.setFlap(false);
    this.tapper.reset();
    this.setVisible(this.shown);
  }

  /** Left-handed: `body.lefty` mirrors the buttons' sides in the CSS (DirectionPad measures
   *  where its pad is on each touch, so nothing here needs to know). */
  setLeftHanded(on: boolean): void {
    document.body.classList.toggle('lefty', on);
  }

  /** Show or hide the on-screen controls (hidden in menus). */
  setVisible(v: boolean): void {
    this.shown = v;
    if (!v) this.ring.classList.remove('show');
    this.pad.setShown(v && this.scheme === 'dpad');
    this.arrows.setShown(v && this.scheme === 'arrows');
    for (const p of this.split) p.setShown(v && this.scheme === 'split');
    this.boost.setShown(v && this.scheme !== 'drag');
  }
}
