import { useEffect, type RefObject } from 'react';

/**
 * Makes everything else on the page inert while the modal is open (the dialog is a direct
 * child of `<body>`), so neither pointer, keyboard nor screen reader can reach the menu.
 */
export function useInertSiblings(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const own = ref.current;
    if (!own || own.parentElement !== document.body) return;
    const changed: HTMLElement[] = [];
    for (const child of Array.from(document.body.children)) {
      if (child === own || !(child instanceof HTMLElement) || child.inert || child.tagName === 'SCRIPT') continue;
      child.inert = true;
      changed.push(child);
    }
    return () => {
      for (const child of changed) child.inert = false;
    };
  }, [ref]);
}
