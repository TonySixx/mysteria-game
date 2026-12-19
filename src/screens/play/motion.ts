/** Reduced motion as the app applies it (`html[data-motion="reduce"]`, settings or OS). */
export function motionReduced(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduce';
}
