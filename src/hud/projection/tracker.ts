import type { AnchorProjector, ScreenPoint } from './projector';

/**
 * Keeps DOM elements glued to board anchors without React renders: one requestAnimationFrame
 * loop projects every registered anchor and writes `transform: translate3d(...)` straight to the
 * element. Elements whose anchor is unknown are hidden (`visibility`), never moved to 0,0.
 */
export interface Tracked {
  key: string;
  /** World units above the anchor (heroes stand ~0.3 high). */
  lift?: number;
  /** Offset in design pixels (1 = 1 px at 1920×1080, scaled like `--u`). */
  dx?: number;
  dy?: number;
  /** Keep the element inside the viewport with this margin (design px). */
  clamp?: number;
  /** Told when the anchor appears or goes (only on changes; for anchors that exist only at times). */
  onPresence?: (present: boolean) => void;
  /** Told the element's new screen position (CSS px) whenever it moves. */
  onMove?: (x: number, y: number) => void;
}

/** `--u` of ui/global.css in JS (1 design px in CSS px for this viewport). */
export function designUnit(width: number, height: number): number {
  if (height > width) return Math.max(0.42, Math.min(width / 1000, height / 1700));
  const u = Math.min(width / 1920, height / 1080);
  return width <= 1100 || height <= 640 ? Math.max(0.42, u) : u;
}

export class AnchorTracker {
  private readonly items = new Map<HTMLElement, Tracked>();
  private readonly present = new Map<HTMLElement, boolean>();
  private raf: number | null = null;
  private unsubscribeFrame: (() => void) | null = null;
  private readonly point: ScreenPoint = { x: 0, y: 0 };

  constructor(private projector: AnchorProjector | null) {}

  setProjector(projector: AnchorProjector | null): void {
    this.stop();
    this.projector = projector;
    this.update();
    if (this.items.size > 0) this.ensureLoop();
  }

  /** Starts tracking `el`; the returned function stops it. */
  track(el: HTMLElement, spec: Tracked): () => void {
    this.items.set(el, spec);
    this.place(el, spec, this.unit());
    this.ensureLoop();
    return () => {
      this.items.delete(el);
      this.present.delete(el);
      if (this.items.size === 0) this.stop();
    };
  }

  /** Changes what an element follows (same element). */
  retarget(el: HTMLElement, spec: Tracked): void {
    if (!this.items.has(el)) return;
    this.items.set(el, spec);
    this.place(el, spec, this.unit());
  }

  /** Screen position of an anchor right now (for one-off placement). */
  locate(key: string, out: ScreenPoint, lift = 0): boolean {
    return this.projector?.project(key, out, lift) ?? false;
  }

  /** Places everything once (tests, resize). */
  update(): void {
    const u = this.unit();
    for (const [el, spec] of this.items) this.place(el, spec, u);
  }

  dispose(): void {
    this.stop();
    this.items.clear();
  }

  private unit(): number {
    return typeof window === 'undefined' ? 1 : designUnit(window.innerWidth, window.innerHeight);
  }

  private place(el: HTMLElement, spec: Tracked, u: number): void {
    const p = this.point;
    const found = this.projector !== null && this.projector.project(spec.key, p, spec.lift ?? 0);
    if (spec.onPresence && this.present.get(el) !== found) {
      this.present.set(el, found);
      spec.onPresence(found);
    }
    if (!found) {
      if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden';
      return;
    }
    let x = p.x + (spec.dx ?? 0) * u;
    let y = p.y + (spec.dy ?? 0) * u;
    if (spec.clamp !== undefined && typeof window !== 'undefined') {
      const m = spec.clamp * u;
      x = Math.min(Math.max(x, m), window.innerWidth - m);
      y = Math.min(Math.max(y, m), window.innerHeight - m);
    }
    // "0px", as the browser normalises it: the comparison below then skips unchanged writes.
    const transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0px)`;
    if (el.style.transform !== transform) {
      el.style.transform = transform;
      spec.onMove?.(Math.round(x), Math.round(y));
    }
    if (el.style.visibility === 'hidden') el.style.visibility = '';
  }

  private ensureLoop(): void {
    if (this.raf !== null || this.unsubscribeFrame) return;
    // The renderer's frame callback (after camera moves, matches the frame on screen); a plain
    // animation-frame loop for projectors without one.
    if (this.projector?.onFrame) {
      this.unsubscribeFrame = this.projector.onFrame(() => this.update());
      return;
    }
    if (typeof requestAnimationFrame === 'undefined') return;
    const frame = () => {
      this.raf = requestAnimationFrame(frame);
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this.update();
    };
    this.raf = requestAnimationFrame(frame);
  }

  private stop(): void {
    if (this.raf !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.raf);
    this.raf = null;
    this.unsubscribeFrame?.();
    this.unsubscribeFrame = null;
  }
}
