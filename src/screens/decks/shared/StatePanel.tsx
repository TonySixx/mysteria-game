import { EmptyState, type EmptyStateProps } from '../../../ui/components/EmptyState';
import { Panel } from '../../../ui/components/Panel';
import { cx } from '../../../ui/cx';
import styles from './StatePanel.module.css';

/**
 * Error, empty, not-found and limit states of the deck and collection screens: the kit
 * EmptyState on an ornate panel, so its text never sits on the busy backdrop (review M7).
 */
export function StatePanel({ className, ...props }: EmptyStateProps) {
  return (
    <Panel variant="ornate" padding="md" className={cx(styles.panel, className)}>
      <EmptyState {...props} />
    </Panel>
  );
}
