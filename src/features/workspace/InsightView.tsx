import React, { useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { formatMoney } from '../../shared/money.ts';
import {
  AccessibleChart,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
} from '../../design/primitives.tsx';

export function InsightView() {
  const { activeOrg } = useAuth();
  const [days, setDays] = useState(90);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  async function loadInsight() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<Record<string, unknown>>(`/api/insight/dashboard?days=${days}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? { message: err.message, referenceId: err.referenceId } : { message: 'Failed to load Insight metrics.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInsight();
  }, [activeOrg?.id, days]);

  if (!activeOrg) return null;

  const metrics = (data?.metrics ?? {}) as Record<string, number | null>;
  const definitions = (data?.definitions ?? {}) as Record<string, string>;
  const currency = String(data?.currency ?? activeOrg.currency);
  const monthlyTrend = (data?.monthlyTrend ?? []) as Array<{ month: string; order_count: number; volume_minor: number }>;
  const branchSummary = (data?.branchSummary ?? []) as Array<{ id: string; name: string; code: string; region: string; tracked_skus: number; valuation_minor: number }>;
  const supplierPerf = (data?.supplierPerformance ?? []) as Array<{ supplier_org_id: string; supplier_name: string; order_count: number; fulfilled_count: number; spend_minor: number }>;
  const forecasting = (data?.forecasting ?? {}) as Record<string, string | number>;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Insight']}
        title="MTAANEX Insight"
        subtitle="Computed strictly from persisted database records. Empty states and forecasting boundaries are reported honestly."
        action={
          <div className="flex items-center gap-1 p-1 rounded-md bg-graphite border border-hairline">
            {[30, 90, 365].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-1.5 text-xs font-mono rounded-sm ${
                  days === d ? 'bg-surface text-ivory border border-hairline-strong' : 'text-muted hover:text-ivory'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadInsight} />
      ) : (
        <div className="space-y-6">
          {/* Metric Definitions & Actuals */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                label: 'Procurement Volume',
                val: formatMoney(Number(metrics.procurementVolumeMinor ?? 0), currency),
                def: definitions.procurementVolume,
              },
              {
                label: 'Order Completion Rate',
                val: metrics.orderCompletionRatePct !== null ? `${metrics.orderCompletionRatePct}%` : 'Insufficient data',
                def: definitions.orderCompletionRate,
              },
              {
                label: 'Inventory Turnover',
                val: metrics.inventoryTurnover !== null ? `${metrics.inventoryTurnover}x` : 'Insufficient data',
                def: definitions.inventoryTurnover,
              },
              {
                label: 'Stock-Out Count',
                val: `${metrics.stockOutCount ?? 0} SKU(s)`,
                def: definitions.stockOutFrequency,
              },
              {
                label: 'Delivery Performance',
                val: metrics.deliveryPerformancePct !== null ? `${metrics.deliveryPerformancePct}%` : 'Insufficient data',
                def: definitions.deliveryPerformance,
              },
              {
                label: 'Reconciliation Rate',
                val: metrics.reconciliationRatePct !== null ? `${metrics.reconciliationRatePct}%` : 'Insufficient data',
                def: definitions.reconciliationRate,
              },
            ].map((m) => (
              <div key={m.label} className="border border-hairline bg-graphite rounded-lg p-4">
                <p className="text-xs text-muted">{m.label}</p>
                <p className="font-display text-xl font-semibold tabular-nums text-ivory mt-1">{m.val}</p>
                <p className="text-[11px] text-muted mt-2 leading-relaxed">{m.def}</p>
              </div>
            ))}
          </div>

          <AccessibleChart
            title="Monthly Purchasing Trend"
            periodLabel={`Last ${days} days`}
            unitLabel={currency}
            primaryLabel="Order Volume"
            data={monthlyTrend.map((m) => ({
              label: m.month,
              value: m.volume_minor / 100,
              formattedValue: formatMoney(m.volume_minor, currency),
            }))}
          />

          <div className="grid lg:grid-cols-2 gap-6">
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline">
                <h2 className="text-sm font-semibold text-ivory">Branch Stock Valuation</h2>
              </div>
              <div className="divide-y divide-hairline">
                {branchSummary.map((b) => (
                  <div key={b.id} className="px-4 py-3 flex items-center justify-between text-xs">
                    <span className="text-ivory">{b.code} · {b.name} ({b.tracked_skus} SKUs)</span>
                    <span className="font-mono tabular-nums text-ivory">{formatMoney(b.valuation_minor, currency)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline">
                <h2 className="text-sm font-semibold text-ivory">Supplier Performance</h2>
              </div>
              {supplierPerf.length === 0 ? (
                <p className="p-4 text-xs text-muted">No supplier orders recorded in this period.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {supplierPerf.map((s) => (
                    <div key={s.supplier_org_id} className="px-4 py-3 flex items-center justify-between text-xs">
                      <div>
                        <p className="text-ivory font-medium">{s.supplier_name}</p>
                        <p className="text-muted">{s.fulfilled_count} / {s.order_count} orders fulfilled</p>
                      </div>
                      <span className="font-mono tabular-nums text-ivory">{formatMoney(s.spend_minor, currency)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Honest Forecasting Contract */}
          <section className="border border-hairline bg-graphite rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="font-display text-base font-semibold text-ivory">Demand &amp; Cashflow Forecasting</h2>
              <span className="text-xs font-mono text-warning border border-warning/40 bg-warning/10 px-2 py-0.5 rounded-md">
                {String(forecasting.status ?? 'Not available')}
              </span>
            </div>
            <p className="text-xs text-muted">
              Observed history: <span className="font-mono text-ivory">{String(forecasting.observedMonths ?? 0)}</span> month(s) · Required minimum: <span className="font-mono text-ivory">{String(forecasting.minimumHistoryMonthsRequired ?? 6)}</span> months.
            </p>
            <p className="text-xs text-muted mt-1">{String(forecasting.assumptions)}</p>
            <p className="text-xs text-muted mt-1">Confidence limits: {String(forecasting.confidenceLimits)}</p>
          </section>
        </div>
      )}
    </div>
  );
}
