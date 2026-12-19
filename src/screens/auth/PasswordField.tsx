import { forwardRef, useState, type ReactNode } from 'react';
import { Icon } from '../../ui/components/Icon';
import { TextField, type TextFieldProps } from '../../ui/components/TextField';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import styles from './Auth.module.css';

export interface PasswordFieldProps extends Omit<TextFieldProps, 'type' | 'trailing'> {
  label: ReactNode;
  autoComplete: 'current-password' | 'new-password';
}

/** Password input with a show/hide toggle (keyboard reachable, announces its state). */
export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(function PasswordField(props, ref) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      ref={ref}
      {...props}
      type={visible ? 'text' : 'password'}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      trailing={
        <button
          type="button"
          className={styles.reveal}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          title={visible ? 'Hide password' : 'Show password'}
          onClick={() => {
            playUiSound(visible ? UI_SOUNDS.toggleOff : UI_SOUNDS.toggleOn);
            setVisible((v) => !v);
          }}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size="100%" />
        </button>
      }
    />
  );
});
