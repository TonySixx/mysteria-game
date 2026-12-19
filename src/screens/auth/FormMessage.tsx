import type { ReactNode } from 'react';
import { Icon } from '../../ui/components/Icon';
import styles from './Auth.module.css';

/** Message above a form's submit button: an error (`role="alert"`) or a calm note (`status`). */
export function FormMessage({ tone, children, id }: { tone: 'error' | 'info'; children: ReactNode; id?: string }) {
  return (
    <p id={id} className={tone === 'error' ? styles.formError : styles.formInfo} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={tone === 'error' ? 'alert' : 'info'} />
      <span>{children}</span>
    </p>
  );
}
