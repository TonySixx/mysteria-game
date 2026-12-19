import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS, type UiSoundId } from '../sound';
import type { ForcedState } from './Button';
import styles from './CrystalHexButton.module.css';

export interface CrystalHexButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: ReactNode;
  /** teal = ready (pulses when `pulse`), violet = waiting / opponent's turn. */
  tone?: 'teal' | 'violet';
  /** Draws attention (e.g. no playable moves left). Off with reduced motion. */
  pulse?: boolean;
  sound?: UiSoundId | false;
  forceState?: ForcedState;
}

/** Gilded octagonal crystal button of the battle HUD (battlefield.png "END TURN"). */
export const CrystalHexButton = forwardRef<HTMLButtonElement, CrystalHexButtonProps>(function CrystalHexButton(
  { children, tone = 'teal', pulse = false, sound = UI_SOUNDS.confirm, forceState, className, onClick, onPointerEnter, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(styles.hex, styles[tone], pulse && styles.pulse, forceState && styles[`force-${forceState}`], className)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse' && !rest.disabled) playUiSound(UI_SOUNDS.hover);
        onPointerEnter?.(e);
      }}
      onClick={(e) => {
        playUiSound(sound);
        onClick?.(e);
      }}
      {...rest}
    >
      <span className={styles.glow} aria-hidden="true" />
      <span className={styles.label}>{children}</span>
    </button>
  );
});
