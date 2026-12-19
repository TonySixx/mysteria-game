import { describe, expect, it } from 'vitest';
import { collectDevTools, type DevToolLoader } from './devTools';

const loader = (): DevToolLoader => () => Promise.resolve({ default: () => null });

describe('dev tool registry', () => {
  it('names tools by their folder and sorts them', () => {
    const tools = collectDevTools({ '../dev/models/index.tsx': loader(), '../dev/cardbacks/index.tsx': loader() });
    expect([...tools.keys()]).toEqual(['cardbacks', 'models']);
  });
  it('lets a folder index.tsx replace a built-in fallback', () => {
    const builtIn = loader();
    const folder = loader();
    const tools = collectDevTools({ '../dev/playground/index.tsx': folder }, { playground: builtIn });
    expect(tools.get('playground')).toBe(folder);
  });
  it('keeps built-ins when no folder provides them', () => {
    const builtIn = loader();
    expect(collectDevTools({}, { playground: builtIn }).get('playground')).toBe(builtIn);
  });
  it('ignores files that do not follow the convention', () => {
    const tools = collectDevTools({ '../dev/Bad_Name/index.tsx': loader(), '../dev/models/Viewer.tsx': loader() });
    expect(tools.size).toBe(0);
  });
});
