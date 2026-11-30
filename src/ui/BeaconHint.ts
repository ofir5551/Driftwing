/**
 * The way-finding glow: warm light pooled on the screen's left or right edge, with a bold
 * double chevron, toward a beacon out of view (`world/beaconBearing` decides where and how much). No
 * button, no gesture, no words: it only says "this way" and fades once the beacon is back.
 */
export class BeaconHint {
  private readonly el: HTMLDivElement;
  private side = 0;
  private shown = -1;

  constructor(ui: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'beacon-hint';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = `<svg class="beacon-hint-mark" viewBox="0 0 40 48"><path d="M6 8 L20 24 L6 40 M20 8 L34 24 L20 40"/></svg>`;
    ui.append(this.el);
  }

  /** Each frame: the side (-1 left, 1 right) and how lit (0..1). Touches the DOM only on change. */
  update(side: -1 | 1, strength: number): void {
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
  }
}
