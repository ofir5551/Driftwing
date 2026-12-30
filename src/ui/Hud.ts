import type { Progress } from '../core/Progress';

const R = 26;
const CIRC = 2 * Math.PI * R;
const NOTICE_SECONDS = 3.5;
const NOTICE_GAP = 0.9; // s after a toast fades before a waiting notice shows

/**
 * Minimal HUD: a flow ring around the wisp count, lanterns reached beside it. The score is
 * kept for the pause menu and the Rest card, out of the sightline while flying. It fades away
 * when nothing is happening so the landscape gets the screen.
 */
export class Hud {
  readonly el: HTMLDivElement;
  private readonly ringEl: HTMLDivElement;
  private readonly arc: SVGCircleElement;
  private readonly glowArc: SVGCircleElement;
  private readonly count: HTMLSpanElement;
  private readonly lanterns: HTMLSpanElement;
  private readonly toastEl: HTMLDivElement;
  private toastTimer = 0;
  /** Notices waiting for the toast (journey unlocks), so they never cut a hint or lantern short. */
  private readonly notices: string[] = [];
  private noticeGap = 0;
  /** The toast on screen came from the notice queue. */
  private showingNotice = false;
  private readonly trickEl: HTMLDivElement;
  private trickTimer = 0;
  private stoopTenths = -1;
  private opacity = 0;
  private lastOpacity = -1;
  private lastDash = -1;
  private lastFlowing = false;
  private lastCount = -1;
  private lastLanterns = -1;
  visible = false;

  constructor(ui: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    this.el.innerHTML = `
      <div class="hud-ring">
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="${R}" class="ring-bg"/>
          <circle cx="32" cy="32" r="${R}" class="ring-glow" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}"/>
          <circle cx="32" cy="32" r="${R}" class="ring-flow" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}"/>
        </svg>
        <span class="hud-count">0</span>
      </div>
      <div class="hud-side">
        <span class="hud-lanterns" title="Lanterns reached"></span>
      </div>`;
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    this.trickEl = document.createElement('div');
    this.trickEl.className = 'trick-toast';
    ui.append(this.el, this.toastEl, this.trickEl);
    this.ringEl = this.el.querySelector('.hud-ring')!;
    this.arc = this.el.querySelector('.ring-flow')!;
    this.glowArc = this.el.querySelector('.ring-glow')!;
    this.count = this.el.querySelector('.hud-count')!;
    this.lanterns = this.el.querySelector('.hud-lanterns')!;
  }

  /** A toast is on screen (a hint waits rather than cut it short). */
  get busy(): boolean {
    return this.toastTimer > 0;
  }

  /** Over a nearly white level the words get a dark edge instead of their glow. */
  setPale(on: boolean): void {
    document.body.classList.toggle('pale-ground', on);
  }

  toast(text: string, seconds = 3): void {
    // A notice cut short goes back to the front of the queue.
    if (this.showingNotice && this.toastTimer > 1) this.notices.unshift(this.toastEl.textContent);
    this.show(text, seconds, 'toast');
  }

  /**
   * A lantern's note: a toast in a smaller, softer hand, so two lines fit an upright phone. A
   * quote's author goes on a smaller line of its own beneath.
   */
  note(text: string, seconds: number, by?: string): void {
    if (this.showingNotice && this.toastTimer > 1) this.notices.unshift(this.toastEl.textContent);
    this.show(text, seconds, 'note');
    if (by) {
      const line = document.createElement('span');
      line.className = 'note-by';
      line.textContent = `— ${by}`;
      this.toastEl.append(line);
    }
  }

  /**
   * A quiet message that waits for the toast to be free. It is shown from `update` (a frame),
   * so a toast raised later in the same step (a lantern awakening) still goes first.
   */
  notice(text: string): void {
    this.notices.push(text);
  }

  /** The flight is over: drop any toast, trick readout and waiting notice. */
  clearMessages(): void {
    this.notices.length = 0;
    this.toastTimer = this.trickTimer = 0;
    this.showingNotice = false;
    this.toastEl.classList.remove('show');
    this.trickEl.classList.remove('show');
  }

  private show(text: string, seconds: number, kind: 'toast' | 'notice' | 'note'): void {
    this.showingNotice = kind === 'notice';
    this.toastEl.textContent = text;
    this.toastEl.classList.toggle('notice', kind === 'notice');
    this.toastEl.classList.toggle('note', kind === 'note');
    this.toastEl.classList.add('show');
    this.toastTimer = seconds;
  }

  /** A landed trick's (or reached lantern's) name and points: smaller and quicker than a toast, never covering one. */
  trick(name: string, points: number): void {
    this.stoopTenths = -1; // the live readout's text was just replaced
    this.trickEl.textContent = points > 0 ? `${name}  +${points.toLocaleString()}` : name;
    this.trickEl.classList.add('show');
    // Restart a brief pop without forcing a synchronous layout reflow (offsetWidth).
    this.trickEl.animate?.(
      [
        { transform: 'translateX(-50%) scale(0.92)' },
        { transform: 'translateX(-50%) scale(1.04)', offset: 0.4 },
        { transform: 'translateX(-50%) scale(1)' },
      ],
      { duration: 240, easing: 'ease-out' },
    );
    this.trickTimer = 1.4;
  }

  /**
   * The running dive-bomb multiplier. Called every step, so the text is only rebuilt when the
   * displayed tenth changes; it fades on its own shortly after the calls stop.
   */
  stoop(scale: number): void {
    const tenths = Math.round(scale * 10);
    if (tenths !== this.stoopTenths) {
      this.stoopTenths = tenths;
      this.trickEl.textContent = `Dive-bomb  ×${(tenths / 10).toFixed(1)}`;
    }
    this.trickEl.classList.add('show');
    this.trickTimer = 0.3;
  }

  pulse(): void {
    // Compositor-only pulse: avoids forcing a synchronous layout reflow on every wisp pickup.
    this.ringEl.animate?.(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.14)', offset: 0.3 },
        { transform: 'scale(1)' },
      ],
      { duration: 350, easing: 'ease-out' },
    );
  }

  update(dt: number, p: Progress, forceShow: boolean): void {
    // Visible while active (recent pickups or flow), then a slow fade out.
    const active = forceShow || p.idle < 4 || p.flow > 0.05;
    const target = this.visible && active ? 1 : 0;
    this.opacity += (target - this.opacity) * Math.min(1, dt * (target > this.opacity ? 6 : 0.8));
    const qOp = Math.round(this.opacity * 200);
    if (qOp !== this.lastOpacity) {
      this.lastOpacity = qOp;
      this.el.style.opacity = (qOp / 200).toFixed(3);
    }
    if (p.count !== this.lastCount) {
      this.lastCount = p.count;
      this.count.textContent = String(p.count);
    }
    if (p.reached !== this.lastLanterns) {
      this.lastLanterns = p.reached;
      this.lanterns.textContent = p.reached > 0 ? `✦ ${p.reached}` : '';
    }
    const dash = Math.round(CIRC * (1 - p.flow) * 2) / 2;
    if (dash !== this.lastDash) {
      this.lastDash = dash;
      const s = dash.toFixed(1);
      this.arc.style.strokeDashoffset = s;
      this.glowArc.style.strokeDashoffset = s;
    }
    const flowing = p.flow > 0.6;
    if (flowing !== this.lastFlowing) {
      this.lastFlowing = flowing;
      this.el.classList.toggle('flowing', flowing);
    }
    if (this.trickTimer > 0) {
      this.trickTimer -= dt;
      if (this.trickTimer <= 0) this.trickEl.classList.remove('show');
    }
    // Paused, the toast is hidden: a notice keeps its time for when play resumes.
    if (this.toastTimer > 0 && !(forceShow && this.showingNotice)) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('show');
        this.noticeGap = NOTICE_GAP;
      }
    }
    // Notices wait for play (not the title screen, not paused) and for the toast to be free.
    if (this.notices.length > 0 && this.visible && !forceShow && this.toastTimer <= 0) {
      this.noticeGap -= dt;
      if (this.noticeGap <= 0) this.show(this.notices.shift()!, NOTICE_SECONDS, 'notice');
    }
  }
}
