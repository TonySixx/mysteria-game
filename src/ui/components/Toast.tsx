import { useEffect, useRef } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import { Icon, type IconName } from './Icon';
import { useToasts, type ToastItem, type ToastTone } from './toastStore';
import styles from './Toast.module.css';

const ICONS: Record<ToastTone, IconName> = { info: 'info', success: 'success', warning: 'alert', error: 'alert' };

function ToastView({ item }: { item: ToastItem }) {
  const dismiss = useToasts((s) => s.dismiss);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    playUiSound(item.tone === 'error' ? UI_SOUNDS.invalid : UI_SOUNDS.notify);
    if (item.duration <= 0) return;
    timer.current = setTimeout(() => dismiss(item.id), item.duration);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [item.id, item.duration, item.tone, dismiss]);

  return (
    <div className={cx(styles.toast, styles[item.tone])} role={item.tone === 'error' ? 'alert' : 'status'}>
      <Icon name={ICONS[item.tone]} className={styles.icon} />
      <div className={styles.text}>
        {item.title && <strong className={styles.title}>{item.title}</strong>}
        <span>{item.message}</span>
      </div>
      {item.action && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            item.action?.onClick();
            dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
      <button type="button" className={styles.close} aria-label="Dismiss" onClick={() => dismiss(item.id)}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Renders the toast stack (top centre). Mounted once by the app shell. */
export function ToastHost() {
  const items = useToasts((s) => s.items);
  return (
    <div className={styles.host} aria-live="polite" aria-relevant="additions">
      {items.map((item) => (
        <ToastView key={item.id} item={item} />
      ))}
    </div>
  );
}
