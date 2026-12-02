/**
 * The way-finding glow: warm light pooled on the screen's left or right edge, with a single
 * chevron, toward a beacon out of view; the glow is brighter the farther round it is
 * (`world/beaconBearing` decides where and how much). No button, no gesture, no words: it only
 * says "this way" and fades once the beacon is back.
 */
export class BeaconHint {
  private readonly el: HTMLDivElement;
  private readonly glowEl: HTMLDivElement;
  private side = 0;
  private shown = -1;
  private glowShown = -1;

  constructor(ui: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'beacon-hint';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = `<div class="beacon-hint-glow"></div><svg class="beacon-hint-mark" viewBox="0 0 26 48"><path d="M6 8 L20 24 L6 40"/></svg>`;
    this.glowEl = this.el.querySelector<HTMLDivElement>('.beacon-hint-glow')!;
    ui.append(this.el);
  }

  /**
   * Each frame: the side (-1 left, 1 right), how present (0..1, the chevron and glow together) and
   * how bright the glow is (0..1, by how far round the beacon is). Touches the DOM only on change.
   */
  update(side: -1 | 1, strength: number, glow: number): void {
    if (side !== this.side) {
      this.side = side;
      this.el.classList.toggle('left', side < 0);
    }
    // Hundredths: fine enough for a fade, coarse enough to skip most frames' style writes.
    const q = Math.round(strength * 100);
    if (q !== this.shown) {
      this.shown = q;
      this.el.style.opacity = (q / 100).toFixed(2);
      this.el.classList.toggle('on', q > 0);
    }
    const g = Math.round(glow * 100);
    if (g !== this.glowShown) {
      this.glowShown = g;
      this.glowEl.style.opacity = (g / 100).toFixed(2);
    }
  }
}
