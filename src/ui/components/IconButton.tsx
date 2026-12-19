import { forwardRef, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS, type UiSoundId } from '../sound';
import { Icon, type IconName } from './Icon';
import type { ForcedState } from './Button';
import styles from './IconButton.module.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'children'> {
  /** Glyph from the icon set, or any custom node. */
  icon: IconName | ReactNode;
  /** Accessible name (required: the button has no visible text). */
  label: string;
  size?: 'lg' | 'md' | 'sm';
  tone?: 'teal' | 'violet';
  type?: 'button' | 'submit';
  /** Toggle buttons (mute): sets `aria-pressed`. */
  pressed?: boolean;
  /** Small count/alert bubble at the top-right. */
  badge?: ReactNode;
  sound?: UiSoundId | false;
  forceState?: ForcedState;
}

/** Round gilded medallion with a teal glass face and a gold glyph (menu.png settings/sound, battlefield.png flag). */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, size = 'md', tone = 'teal', type = 'button', pressed, badge, sound = UI_SOUNDS.click, forceState, className, onClick, onPointerEnter, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(styles.button, styles[size], styles[tone], forceState && styles[`force-${forceState}`], className)}
      aria-label={label}
      title={rest.title ?? label}
      aria-pressed={pressed}
      disabled={disabled}
      onPointerEnter={(event: PointerEvent<HTMLButtonElement>) => {
        if (!disabled && event.pointerType === 'mouse') playUiSound(UI_SOUNDS.hover);
        onPointerEnter?.(event);
      }}
      onClick={(event) => {
        playUiSound(sound);
        onClick?.(event);
      }}
      {...rest}
    >
      <span className={styles.body}>
        <span className={styles.face} aria-hidden="true" />
        <span className={styles.glyph} aria-hidden="true">
          {typeof icon === 'string' ? <Icon name={icon as IconName} tone="gold" size="100%" /> : icon}
        </span>
        {badge !== undefined && badge !== null && badge !== false && <span className={styles.badge}>{badge}</span>}
      </span>
    </button>
  );
});
