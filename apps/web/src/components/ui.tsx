import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { MessageKey } from '@krishilink/shared';
import { useI18n } from '../i18n/I18nProvider';

export function Button({
  variant = 'primary',
  busy,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'link';
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className={`btn btn-${variant}${props.className ? ` ${props.className}` : ''}`}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function Notice({
  kind = 'info',
  children,
  role,
}: {
  kind?: 'info' | 'warning' | 'error' | 'success';
  children: ReactNode;
  role?: 'alert' | 'status';
}) {
  const icon = { info: 'i', warning: '!', error: '✕', success: '✓' }[kind];
  return (
    <div className={`notice notice-${kind}`} role={role}>
      <span aria-hidden="true" className="notice-icon">
        {icon}
      </span>
      <div>{children}</div>
    </div>
  );
}

export function Loading() {
  const { t } = useI18n();
  return (
    <p className="state" role="status">
      {t('common.loading')}
    </p>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="state state-empty">{children}</p>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <Notice kind="error" role="alert">
      <p>{message}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </Notice>
  );
}

const STATUS_SYMBOL: Record<string, string> = {
  DRAFT: '✎',
  PUBLISHED: '●',
  PAUSED: '⏸',
  FILLED: '◼',
  CANCELLED: '✕',
  COMPLETED: '✓',
  PENDING: '…',
  ACCEPTED: '✓',
  REJECTED: '✕',
  WITHDRAWN: '↩',
  OFFERED: '→',
  CONFIRMED: '✓',
  DECLINED: '✕',
  NO_SHOW: '∅',
  PROPOSED: '…',
  WORKER_ACCEPTED: '✓',
  CONFLICT: '!',
  OPEN: '…',
  RESOLVED: '✓',
  DISMISSED: '✕',
  ACTIVE: '●',
  SUSPENDED: '⏸',
  DELETED: '✕',
};

/** Status text with a symbol, so meaning never depends on colour alone. */
export function StatusBadge({ status, label }: { status: string; label: string }) {
  return (
    <span className={`badge badge-${status.toLowerCase().replace(/_/g, '-')}`}>
      <span aria-hidden="true">{STATUS_SYMBOL[status] ?? '•'} </span>
      {label}
    </span>
  );
}

export function PageHeader({
  title,
  actions,
  subtitle,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function labelKey(prefix: string, value: string): MessageKey {
  return `${prefix}.${value}` as MessageKey;
}
