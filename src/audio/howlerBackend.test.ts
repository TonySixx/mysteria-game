import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A minimal Howler: records every Howl and models the HTML5 pool and the context state. */
const fake = vi.hoisted(() => {
  type Listener = () => void;
  const ctxListeners = new Set<Listener>();
  const ctx = {
    state: 'suspended' as AudioContextState,
    resume: () => Promise.resolve(),
    addEventListener: (_: string, l: Listener) => ctxListeners.add(l),
    removeEventListener: (_: string, l: Listener) => ctxListeners.delete(l),
  };
  const howls: { opts: { html5?: boolean; src: string[] }; poolAtCreation: number; loaded: () => void }[] = [];
  const Howler = {
    ctx,
    autoSuspend: true,
    autoUnlock: false,
    html5PoolSize: 10,
    _html5AudioPool: [] as unknown[],
    volume: () => undefined,
    _unlockAudio: () => undefined,
  };
  class Howl {
    private handlers = new Map<string, ((...a: unknown[]) => void)[]>();
    constructor(opts: { html5?: boolean; src: string[] }) {
      // Howler takes an element from the pool for every HTML5 sound it creates.
      const poolAtCreation = Howler._html5AudioPool.length;
      if (opts.html5) Howler._html5AudioPool.pop();
      howls.push({ opts, poolAtCreation, loaded: () => this.handlers.get('load')?.forEach((h) => h()) });
    }
    once(name: string, h: (...a: unknown[]) => void) {
      this.handlers.set(name, [...(this.handlers.get(name) ?? []), h]);
    }
    on(name: string, h: (...a: unknown[]) => void) {
      this.once(name, h);
    }
    duration() {
      return 1;
    }
    unload() {}
  }
  const run = () => {
    ctx.state = 'running';
    for (const l of [...ctxListeners]) l();
  };
  return { Howl, Howler, howls, ctx, run };
});

vi.mock('howler', () => ({ Howl: fake.Howl, Howler: fake.Howler }));

const { createHowlerBackend } = await import('./howlerBackend');

beforeEach(() => {
  fake.howls.length = 0;
  fake.ctx.state = 'suspended';
  fake.Howler._html5AudioPool.length = 0;
});

describe('howler backend: HTML5 pool (QA D3 "HTML5 Audio pool exhausted")', () => {
  it('decodes SFX through Web Audio and streams only music', () => {
    const backend = createHowlerBackend();
    backend.load('sfx.ogg', ['sfx.ogg'], { stream: false, loop: false, duration: 1 });
    expect(fake.howls).toHaveLength(1);
    expect(fake.howls[0].opts.html5).toBe(false);
  });

  it('does not create a streamed (HTML5) sound before audio is unlocked', () => {
    const backend = createHowlerBackend();
    backend.load('music.ogg', ['music.ogg'], { stream: true, loop: true, duration: 240 });
    expect(fake.howls).toHaveLength(0);
    expect(backend.loadState('music.ogg')).toBe('loading');
    const events: string[] = [];
    backend.subscribe((e) => events.push(e.type));
    fake.run();
    expect(fake.howls).toHaveLength(1);
    expect(fake.howls[0].opts.html5).toBe(true);
    // The pool held unlocked elements when the HTML5 sound took one: no fresh, locked element.
    expect(fake.howls[0].poolAtCreation).toBeGreaterThan(0);
    expect(events).toContain('unlocked');
    fake.howls[0].loaded();
    expect(backend.loadState('music.ogg')).toBe('ready');
  });

  it('tops the pool up when the context already runs without Howler having filled it (autoplay allowed)', () => {
    fake.ctx.state = 'running';
    const backend = createHowlerBackend();
    backend.load('music.ogg', ['music.ogg'], { stream: true, loop: true, duration: 240 });
    expect(fake.howls).toHaveLength(1);
    expect(fake.howls[0].poolAtCreation).toBe(10);
  });

  it('forgets a deferred stream that is unloaded before the unlock', () => {
    const backend = createHowlerBackend();
    backend.load('music.ogg', ['music.ogg'], { stream: true, loop: true, duration: 240 });
    backend.unload('music.ogg');
    fake.run();
    expect(fake.howls).toHaveLength(0);
    expect(backend.loadState('music.ogg')).toBe('idle');
  });
});
