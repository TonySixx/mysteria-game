import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { go, linkTo } from './nav';

export interface RouteLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** Route id (`auth.register`). */
  to: string;
  params?: Record<string, string | number>;
  replace?: boolean;
  children: ReactNode;
}

/**
 * In-app link: a real `<a href>` (middle click, copy link, screen readers) whose plain left
 * click navigates without a page load. Works for routes that are not registered yet.
 */
export function RouteLink({ to, params, replace, onClick, children, ...rest }: RouteLinkProps) {
  const url = linkTo(to, params);
  return (
    <a
      {...rest}
      href={url ?? '#'}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        if (url && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
        event.preventDefault();
        playUiSound(UI_SOUNDS.click);
        go(to, params, { replace });
      }}
    >
      {children}
    </a>
  );
}
