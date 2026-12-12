import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  RefreshCw,
  ShieldAlert,
  Table as TableIcon,
  BarChart2,
  XCircle,
} from 'lucide-react';

export function StatusLabel({
  status,
  tone,
}: {
  status: string;
  tone?: 'positive' | 'warning' | 'danger' | 'info' | 'neutral';
}) {
  const resolvedTone =
    tone ??
    (['Approved', 'Accepted', 'Delivered', 'Completed', 'Paid', 'Confirmed', 'Active', 'Live', 'matched', 'Received'].includes(
      status
    )
      ? 'positive'
      : ['Pending', 'Submitted', 'Processing', 'In Transit', 'Dispatched', 'Partially Paid', 'Partially Fulfilled', 'Sandbox', 'Pending Billing Setup', 'Pending Configuration', 'Open', 'Under Review'].includes(
          status
        )
      ? 'warning'
      : ['Rejected', 'Suspended', 'Cancelled', 'Failed', 'Overdue', 'Void', 'Disputed', 'unmatched', 'Returned'].includes(
          status
        )
      ? 'danger'
      : 'info');

  const Icon =
    resolvedTone === 'positive'
      ? CheckCircle2
      : resolvedTone === 'warning'
      ? Clock
      : resolvedTone === 'danger'
      ? XCircle
      : Info;

  const colorClass =
    resolvedTone === 'positive'
      ? 'text-positive border-positive/30 bg-positive/10'
      : resolvedTone === 'warning'
      ? 'text-warning border-warning/30 bg-warning/10'
      : resolvedTone === 'danger'
      ? 'text-danger border-danger/30 bg-danger/10'
      : 'text-cobalt border-cobalt/30 bg-cobalt/10';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}

export function PageHeader({
  breadcrumbs,
  title,
  subtitle,
  action,
}: {
  breadcrumbs: string[];
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-hairline pb-5 mb-6">
      <div>
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-mono text-muted mb-1.5">
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={crumb}>
              {idx > 0 && <span aria-hidden="true" className="text-hairline-strong">/</span>}
              <span className={idx === breadcrumbs.length - 1 ? 'text-accent font-medium' : ''}>{crumb}</span>
            </React.Fragment>
          ))}
        </nav>
        <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-tight text-ivory leading-tight">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-muted mt-1.5 max-w-2xl">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-12 w-full rounded-md bg-graphite border border-hairline animate-pulse"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-hairline bg-graphite rounded-lg p-8 text-center">
      <h3 className="font-display text-base font-semibold text-ivory">{title}</h3>
      <p className="text-sm text-muted mt-1.5 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  referenceId,
  onRetry,
}: {
  message: string;
  referenceId?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="border border-danger/40 bg-danger/10 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium text-ivory">{message}</p>
          {referenceId && (
            <p className="text-xs font-mono text-muted mt-1">Reference ID: {referenceId}</p>
          )}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-hairline-strong bg-graphite text-ivory hover:bg-surface whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

export function PermissionDeniedState({ permission }: { permission: string }) {
  return (
    <div className="border border-hairline bg-graphite rounded-lg p-6 flex items-start gap-3">
      <ShieldAlert className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <h3 className="text-sm font-semibold text-ivory">Permission restricted</h3>
        <p className="text-sm text-muted mt-1">
          Your organisation role does not include <span className="font-mono text-ivory">{permission}</span>. Contact your organisation owner to adjust access.
        </p>
      </div>
    </div>
  );
}

export interface ChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
  formattedValue: string;
  formattedSecondary?: string;
}

export function AccessibleChart({
  title,
  periodLabel,
  unitLabel,
  primaryLabel,
  secondaryLabel,
  data,
}: {
  title: string;
  periodLabel: string;
  unitLabel: string;
  primaryLabel: string;
  secondaryLabel?: string;
  data: ChartDatum[];
}) {
  const [viewAsTable, setViewAsTable] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);

  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0)));

  return (
    <section className="border border-hairline bg-graphite rounded-lg p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-display text-base font-semibold text-ivory">{title}</h3>
          <p className="text-xs text-muted mt-0.5 font-mono">
            Period: {periodLabel} · Units: {unitLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setViewAsTable((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-hairline bg-surface text-ivory hover:border-hairline-strong whitespace-nowrap shrink-0 transition-colors"
        >
          {viewAsTable ? (
            <>
              <BarChart2 className="w-3.5 h-3.5" aria-hidden="true" />
              View chart
            </>
          ) : (
            <>
              <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
              View as table
            </>
          )}
        </button>
      </div>

      {data.length === 0 ? (
        <p className="text-sm text-muted py-8 text-center">
          No recorded transactions in this period yet.
        </p>
      ) : viewAsTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Period</th>
                <th className="py-2 px-4 font-medium text-right">{primaryLabel}</th>
                {secondaryLabel && <th className="py-2 pl-4 font-medium text-right">{secondaryLabel}</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label} className="border-b border-hairline/60 hover:bg-surface/40 transition-colors">
                  <td className="py-2 pr-4 font-mono text-xs text-ivory">{d.label}</td>
                  <td className="py-2 px-4 text-right tabular-nums text-ivory">{d.formattedValue}</td>
                  {secondaryLabel && (
                    <td className="py-2 pl-4 text-right tabular-nums text-muted">
                      {d.formattedSecondary ?? '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div>
          <div className="flex items-center gap-4 text-xs text-muted mb-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-accent inline-block" aria-hidden="true" />
              {primaryLabel}
            </span>
            {secondaryLabel && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-xs bg-cobalt inline-block" aria-hidden="true" />
                {secondaryLabel}
              </span>
            )}
          </div>
          <div
            className="grid gap-3 items-end pt-6 pb-2 border-b border-hairline/70"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(44px, 1fr))` }}
          >
            {data.map((d, idx) => {
              const hPct = Math.max(8, Math.round((d.value / maxVal) * 124));
              const isFocused = focusedIndex === idx;
              return (
                <div
                  key={d.label}
                  tabIndex={0}
                  role="img"
                  aria-label={`${d.label}: ${d.formattedValue}`}
                  onFocus={() => setFocusedIndex(idx)}
                  onBlur={() => setFocusedIndex(null)}
                  onMouseEnter={() => setFocusedIndex(idx)}
                  onMouseLeave={() => setFocusedIndex(null)}
                  className="flex flex-col items-center gap-1.5 group relative focus:outline-none cursor-default"
                >
                  <span className="text-[11px] font-mono tabular-nums text-muted group-hover:text-ivory group-focus:text-ivory transition-colors">
                    {d.formattedValue}
                  </span>
                  <div className="flex items-end gap-1 w-full justify-center">
                    <div
                      className={`w-full max-w-[38px] rounded-t-sm transition-all duration-200 ${
                        isFocused
                          ? 'bg-accent-hover ring-2 ring-accent/50'
                          : 'bg-accent/90 group-hover:bg-accent'
                      }`}
                      style={{ height: `${hPct}px` }}
                    />
                    {typeof d.secondaryValue === 'number' && (
                      <div
                        className="w-2.5 rounded-t-sm bg-cobalt/80"
                        style={{ height: `${Math.max(6, Math.round((d.secondaryValue / maxVal) * 124))}px` }}
                      />
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-muted truncate max-w-full pt-1">{d.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
