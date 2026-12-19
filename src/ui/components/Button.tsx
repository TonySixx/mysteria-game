import { forwardRef, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS, type UiSoundId } from '../sound';
import { Spinner } from './Spinner';
import styles from './Button.module.css';

export type ButtonVariant = 'menu' | 'cta' | 'plain';
export type ButtonTone = 'teal' | 'violet' | 'sapphire' | 'ruby';
export type ButtonSize = 'lg' | 'md' | 'sm';
/** Gallery/screenshot use only: render a state without the pointer. */
export type ForcedState = 'hover' | 'active' | 'focus';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /**
   * `menu` — gilded bar with a crystal on the left and a chevron tip (menu.png "PLAY VS AI").
   * `cta` — symmetric hexagonal crystal plate (pack-opening.png "REVEAL ALL"); dialogs, confirms.
   * `plain` — gold text button for minor actions ("Forgot password?").
   */
  variant?: ButtonVariant;
  /** Crystal colour: teal = primary/ready, violet = secondary, sapphire = info, ruby = danger. `menu` has teal/violet/ruby. */
  tone?: ButtonTone;
  size?: ButtonSize;
  type?: 'button' | 'submit' | 'reset';
  /** Shows a spinner instead of the label and blocks clicks (keeps the width). */
  loading?: boolean;
  /** Stretch to the container width. */
  fullWidth?: boolean;
  /** Optional glyph before the label (cta/plain). */
  icon?: ReactNode;
  /** Sound on press (`audio()` id); `false` = silent. Default: confirm for teal, click otherwise. */
  sound?: UiSoundId | false;
  forceState?: ForcedState;
}

/**
 * The crystal-in-gilded-bezel button of the style bible (§1.5): idle violet, primary teal,
 * hover lifts 1.04 with an overshoot, a light sweep and sparkles, pressed sinks 2 px.
 * The frame is painted art (src/ui/art, 3/5-slice), the label is always live text.
 */
const SPARKLES = Array.from({ length: 12 }, (_, i) => i);

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'menu',
    tone,
    size = 'md',
    type = 'button',
    loading = false,
    fullWidth = false,
    icon,
    sound,
    forceState,
    className,
    children,
    disabled,
    onClick,
    onPointerEnter,
    ...rest
  },
  ref,
) {
  const resolvedTone: ButtonTone = tone ?? (variant === 'menu' && size !== 'lg' ? 'violet' : 'teal');
  const pressSound = sound === undefined ? (resolvedTone === 'teal' ? UI_SOUNDS.confirm : UI_SOUNDS.click) : sound;
  const inert = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        styles.button,
        styles[variant],
        styles[resolvedTone],
        styles[size],
        fullWidth && styles.fullWidth,
        loading && styles.loading,
        forceState && styles[`force-${forceState}`],
        className,
      )}
      disabled={disabled}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onPointerEnter={(event: PointerEvent<HTMLButtonElement>) => {
        if (!inert && event.pointerType === 'mouse') playUiSound(UI_SOUNDS.hover);
        onPointerEnter?.(event);
      }}
      onClick={(event) => {
        if (inert) {
          event.preventDefault();
          return;
        }
        playUiSound(pressSound);
        onClick?.(event);
      }}
      {...rest}
    >
      <span className={styles.body}>
        {variant !== 'plain' && (
          <span className={styles.art} aria-hidden="true">
            {variant === 'menu' ? (
              <>
                <span className={styles.l} />
                <span className={styles.m} />
                <span className={styles.r} />
              </>
            ) : (
              <>
                <span className={styles.l} />
                <span className={styles.s} />
                <span className={styles.c} />
                <span className={styles.s} />
                <span className={styles.r} />
              </>
            )}
          </span>
        )}
        {variant !== 'plain' && (
          <span className={styles.sweep} aria-hidden="true" />
        )}
        {variant !== 'plain' && (
          <span className={styles.sparkles} aria-hidden="true">
            {SPARKLES.map((i) => (
              <i key={i} />
            ))}
          </span>
        )}
        <span className={styles.label}>
          {icon && <span className={styles.icon}>{icon}</span>}
          <span className={styles.text}>{children}</span>
        </span>
        {loading && (
          <span className={styles.spinner}>
            <Spinner size="sm" label="Loading" />
          </span>
        )}
      </span>
    </button>
  );
});
