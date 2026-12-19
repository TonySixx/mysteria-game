/** DOM labels that follow 3D anchors (projected once per frame, written straight to the elements). */
const elements = new Map<string, HTMLElement>();

export function registerLabel(key: string, el: HTMLElement | null): void {
  if (el) elements.set(key, el);
  else elements.delete(key);
}

export function labelElement(key: string): HTMLElement | undefined {
  return elements.get(key);
}
