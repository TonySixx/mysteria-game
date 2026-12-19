import { describe, expect, it } from 'vitest';
import type { AnchorProjector } from './projector';
import { AnchorTracker, designUnit } from './tracker';

describe('AnchorTracker', () => {
  it('moves tracked elements with transforms and hides them when the anchor is unknown', () => {
    let known = true;
    const tracker = new AnchorTracker({
      project(_key, out) {
        out.x = 100;
        out.y = 50;
        return known;
      },
    });
    const el = document.createElement('div');
    const stop = tracker.track(el, { key: 'hero:self', dx: 10 });
    const u = designUnit(window.innerWidth, window.innerHeight);
    expect(el.style.transform).toBe(`translate3d(${Math.round(100 + 10 * u)}px, 50px, 0px)`);
    known = false;
    tracker.update();
    expect(el.style.visibility).toBe('hidden');
    stop();
    tracker.dispose();
  });

  it('says when an anchor that exists only at times appears and goes, once per change', () => {
    let known = false;
    const tracker = new AnchorTracker({
      project() {
        return known;
      },
    });
    const seen: boolean[] = [];
    const stop = tracker.track(document.createElement('span'), { key: 'hand:focus', onPresence: (p) => seen.push(p) });
    tracker.update();
    known = true;
    tracker.update();
    tracker.update();
    known = false;
    tracker.update();
    expect(seen).toEqual([false, true, false]);
    stop();
    tracker.dispose();
  });

  it('follows the renderer frame callback when the projector has one, and lets go of it', () => {
    const frames = new Set<() => void>();
    let x = 10;
    const projector: AnchorProjector = {
      project(key, out, lift = 0) {
        out.x = x;
        out.y = 200 - lift * 100;
        return key === 'hero:opponent';
      },
      onFrame(callback) {
        frames.add(callback);
        return () => frames.delete(callback);
      },
    };
    const tracker = new AnchorTracker(projector);
    const el = document.createElement('div');
    const stop = tracker.track(el, { key: 'hero:opponent', lift: 1 });
    expect(el.style.transform).toBe('translate3d(10px, 100px, 0px)');
    expect(frames.size).toBe(1);
    x = 40;
    for (const frame of frames) frame();
    expect(el.style.transform).toBe('translate3d(40px, 100px, 0px)');
    stop();
    expect(frames.size).toBe(0);
  });

  it('matches the --u design unit of global.css', () => {
    expect(designUnit(1920, 1080)).toBe(1);
    expect(designUnit(3840, 2160)).toBe(2);
    expect(designUnit(844, 390)).toBeCloseTo(0.42, 5);
    expect(designUnit(390, 844)).toBeCloseTo(0.42, 5);
  });
});
