import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG } from '../testing/catalog.fixture';
import { CardGrid } from './CardGrid';

vi.mock('../../../audio', () => ({ audio: () => ({ play: () => {}, setScene: () => {} }) }));

/** jsdom has no layout: the test drives the sizes the grid measures. */
const dims = { width: 1200, height: 700, probe: 400, scrollTop: 0 };
const observers: (() => void)[] = [];

beforeEach(() => {
  observers.length = 0;
  globalThis.ResizeObserver = class {
    constructor(private cb: () => void) {
      observers.push(() => this.cb());
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => dims.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => dims.height);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => dims.probe);
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => dims.scrollTop);
});
afterEach(() => vi.restoreAllMocks());

const renderedIndices = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('li[data-index]')].map((li) => Number(li.dataset.index));

describe('CardGrid windowing', () => {
  it('follows the scroll position after a resize changes rows and columns (review H2)', () => {
    Object.assign(dims, { width: 1200, height: 700, probe: 400, scrollTop: 0 });
    const { container } = render(
      <CardGrid cards={CATALOG} tileState={() => ({ owned: 1 })} onActivate={() => {}} onInspect={() => {}} label="Cards" />,
    );
    // big tiles, 2 columns: scrolled deep into the list
    dims.scrollTop = 20_000;
    act(() => container.querySelector('[class*="scroller"]')!.dispatchEvent(new Event('scroll')));
    const before = renderedIndices(container);
    expect(before.length).toBeGreaterThan(0);

    // the tiles get smaller (7 columns, much shorter rows); the browser clamps scrollTop without
    // a scroll event reaching the grid first
    Object.assign(dims, { probe: 150, scrollTop: 4000 });
    act(() => observers.forEach((o) => o()));
    // 7 columns of 150 px tiles, rows ≈ 248 px: scrollTop 4000 shows rows 16–18 (cards 112–132).
    // Before the fix the window stayed at the old row index 21 and rendered cards 133+ only.
    const shown = renderedIndices(container);
    expect(shown).toContain(112);
    expect(shown).toContain(132);
  });
});
