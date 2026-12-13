'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Info, TrendingDown, TrendingUp, Minus } from 'lucide-react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function Card({
  children,
  className,
  as: Tag = 'section',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  return (
    <Tag className={cx('rounded-xl border border-[var(--jj-border)] bg-[var(--jj-surface)]', className)}>
      {children}
    </Tag>
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--jj-border)] px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-[var(--jj-text)]">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-xs text-[var(--jj-text-muted)]">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accentSoft';

export function Button({
  children,
  variant = 'secondary',
  className,
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const styles: Record<ButtonVariant, string> = {
    primary:
      'bg-[var(--jj-accent)] text-[var(--jj-accent-ink)] hover:bg-[var(--jj-accent-strong)] font-semibold border border-transparent',
    secondary:
      'bg-[var(--jj-surface-raised)] text-[var(--jj-text)] border border-[var(--jj-border-strong)] hover:border-[var(--jj-accent-border)]',
    ghost:
      'bg-transparent text-[var(--jj-text-secondary)] hover:text-[var(--jj-text)] hover:bg-white/[0.05] border border-transparent',
    danger:
      'bg-[var(--jj-negative-soft)] text-[var(--jj-negative)] border border-[rgba(251,113,133,0.35)] hover:bg-[rgba(251,113,133,0.2)] font-medium',
    accentSoft:
      'bg-[var(--jj-accent-soft)] text-[var(--jj-accent)] border border-[var(--jj-accent-border)] hover:bg-[rgba(52,211,153,0.2)]',
  };
  return (
    <button
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        styles[variant],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
  title,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'info';
  className?: string;
  title?: string;
}) {
  const tones = {
    neutral: 'bg-white/[0.06] text-[var(--jj-text-secondary)] border-white/10',
    positive:
      'bg-[var(--jj-positive-soft)] text-[var(--jj-positive)] border-[rgba(52,211,153,0.3)]',
    negative:
      'bg-[var(--jj-negative-soft)] text-[var(--jj-negative)] border-[rgba(251,113,133,0.3)]',
    warning:
      'bg-[var(--jj-warning-soft)] text-[var(--jj-warning)] border-[rgba(251,191,36,0.3)]',
    info: 'bg-[var(--jj-info-soft)] text-[var(--jj-info)] border-[rgba(125,211,252,0.3)]',
  };
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="jj-label" htmlFor={htmlFor}>
        {label}
        {required ? (
          <span className="ml-1 text-[var(--jj-accent)]" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint && !error ? (
        <p className="mt-1 text-[11px] leading-snug text-[var(--jj-text-muted)]">{hint}</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-[11px] font-medium text-[var(--jj-negative)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  children?: React.ReactNode;
}) {
  const map = {
    info: {
      cls: 'border-[rgba(125,211,252,0.35)] bg-[var(--jj-info-soft)] text-[var(--jj-info)]',
      Icon: Info,
    },
    warning: {
      cls: 'border-[rgba(251,191,36,0.35)] bg-[var(--jj-warning-soft)] text-[var(--jj-warning)]',
      Icon: AlertTriangle,
    },
    error: {
      cls: 'border-[rgba(251,113,133,0.4)] bg-[var(--jj-negative-soft)] text-[var(--jj-negative)]',
      Icon: AlertTriangle,
    },
    success: {
      cls: 'border-[rgba(52,211,153,0.35)] bg-[var(--jj-positive-soft)] text-[var(--jj-positive)]',
      Icon: CheckCircle2,
    },
  } as const;
  const { cls, Icon } = map[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex gap-2 rounded-lg border px-3 py-2.5 text-xs', cls)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 leading-relaxed">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children ? <div className="text-[var(--jj-text-secondary)]">{children}</div> : null}
      </div>
    </div>
  );
}

/**
 * P&L text. Colour is only a hint — the sign and an arrow glyph always carry the
 * meaning too, so profit/loss is legible without colour.
 */
export function Money({
  value,
  currency = 'USD',
  showPlus = true,
  className,
  signed = true,
}: {
  value: number | null | undefined;
  currency?: string;
  showPlus?: boolean;
  className?: string;
  signed?: boolean;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className={cx('font-num text-[var(--jj-text-muted)]', className)}>—</span>;
  }
  const sym =
    currency === 'EUR'
      ? '€'
      : currency === 'GBP'
        ? '£'
        : currency === 'NGN'
          ? '₦'
          : currency === 'ZAR'
            ? 'R'
            : currency === 'JPY'
              ? '¥'
              : '$';
  const sign = value < 0 ? '-' : showPlus && value > 0 && signed ? '+' : '';
  const abs = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const tone =
    signed && value !== 0
      ? value > 0
        ? 'text-[var(--jj-positive)]'
        : 'text-[var(--jj-negative)]'
      : 'text-[var(--jj-text)]';
  return (
    <span className={cx('font-num tabular-nums', tone, className)}>
      {sign}
      {sym}
      {abs}
    </span>
  );
}

export function DirectionGlyph({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) {
    return <Minus className="h-3 w-3 text-[var(--jj-text-muted)]" aria-label="no result" />;
  }
  return value > 0 ? (
    <TrendingUp className="h-3.5 w-3.5 text-[var(--jj-positive)]" aria-label="profit" />
  ) : (
    <TrendingDown className="h-3.5 w-3.5 text-[var(--jj-negative)]" aria-label="loss" />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      {icon ? <div className="text-[var(--jj-accent)]">{icon}</div> : null}
      <p className="text-sm font-medium text-[var(--jj-text)]">{title}</p>
      {description ? (
        <p className="max-w-md text-xs leading-relaxed text-[var(--jj-text-muted)]">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cx('animate-pulse rounded-md bg-white/[0.06]', className)}
    />
  );
}

export function StatTile({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning';
}) {
  const border = {
    neutral: 'border-[var(--jj-border)]',
    positive: 'border-[rgba(52,211,153,0.3)]',
    negative: 'border-[rgba(251,113,133,0.3)]',
    warning: 'border-[rgba(251,191,36,0.35)]',
  }[tone];
  return (
    <div className={cx('rounded-xl border bg-[var(--jj-surface)] px-3.5 py-3', border)}>
      <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--jj-text-muted)]">
        {label}
      </div>
      <div className="mt-1 text-base font-semibold leading-tight text-[var(--jj-text)]">{value}</div>
      {sub ? <div className="mt-0.5 text-[11px] text-[var(--jj-text-muted)]">{sub}</div> : null}
    </div>
  );
}
