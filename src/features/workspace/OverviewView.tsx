import React, { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { formatMoney } from '../../shared/money.ts';
import { formatQty, type UnitOfMeasure } from '../../shared/units.ts';
import {
  AccessibleChart,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';
import type { WorkspaceSection } from './AppShell.tsx';

interface DashboardPayload {
  dataPeriod: { days: number; isDemo: boolean };
  currency: string;
  metrics: {
    totalOrders: number;
    completedOrders: number;
    procurementVolumeMinor: number;
    orderCompletionRatePct: number | null;
    trackedSkus: number;
    lowStockCount: number;
    stockOutCount: number;
    stockValuationMinor: number;
    openInvoices: number;
    outstandingGrossMinor: number;
    totalShipments: number;
    deliveredShipments: number;
  };
  monthlyTrend: Array<{ month: string; order_count: number; volume_minor: number }>;
  branchSummary: Array<{
    id: string;
    name: string;
    code: string;
    region: string;
    tracked_skus: number;
    total_on_hand_milli: number;
    valuation_minor: number;
  }>;
  supplierPerformance: Array<{
    supplier_org_id: string;
    supplier_name: string;
    order_count: number;
    fulfilled_count: number;
    spend_minor: number;
  }>;
}

export function OverviewView({ onNavigate }: { onNavigate: (s: WorkspaceSection) => void }) {
  const { activeOrg } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);
  const [insight, setInsight] = useState<DashboardPayload | null>(null);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [balances, setBalances] = useState<Array<Record<string, unknown>>>([]);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [shipments, setShipments] = useState<Array<Record<string, unknown>>>([]);

  async function loadAll() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const [ins, ord, bal, inv, shp] = await Promise.all([
        apiRequest<DashboardPayload>('/api/insight/dashboard?days=90'),
        apiRequest<{ orders: Array<Record<string, unknown>> }>('/api/trade/orders?limit=5'),
        apiRequest<{ balances: Array<Record<string, unknown>> }>('/api/ops/balances?limit=5'),
        apiRequest<{ invoices: Array<Record<string, unknown>> }>('/api/pay/invoices?limit=5'),
        apiRequest<{ shipments: Array<Record<string, unknown>> }>('/api/flow/shipments?limit=5'),
      ]);
      setInsight(ins);
      setOrders(ord.orders);
      setBalances(bal.balances);
      setInvoices(inv.invoices);
      setShipments(shp.shipments);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? { message: err.message, referenceId: err.referenceId }
          : { message: 'Failed to load workspace overview.' }
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [activeOrg?.id]);

  if (!activeOrg) return null;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Overview']}
        title="Operations Overview"
        subtitle={`${activeOrg.orgType} · ${activeOrg.currency} · Live records for ${activeOrg.name}`}
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('trade')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald hover:bg-emerald-hover whitespace-nowrap"
            >
              <span>Open Trade</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        }
      />

      {/* Verification Status Explanation Banner */}
      <div className="border border-hairline bg-graphite rounded-lg p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <StatusLabel status={activeOrg.verificationStatus} />
          <p className="text-xs text-muted">
            {activeOrg.verificationStatus === 'Approved'
              ? 'Your MTAANEX ID is verified. Your organisation carries the verified badge across supplier listings and RFQs.'
              : 'Unverified organisations can configure branches, inventory, and internal orders, but appear as Pending in the supplier directory until reviewed by Platform Admin.'}
          </p>
        </div>
        {activeOrg.verificationStatus !== 'Approved' && (
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="text-xs font-medium text-emerald hover:underline whitespace-nowrap shrink-0"
          >
            Manage verification docs
          </button>
        )}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadAll} />
      ) : (
        <div className="space-y-6">
          {/* Structured KPI Strip */}
          {insight && (
            <div className="grid grid-cols-2 lg:grid-cols-4 border border-hairline bg-graphite rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-hairline overflow-hidden">
              <div className="p-4 border-t-2 border-t-accent">
                <p className="text-xs font-mono text-muted">90-Day Trade Volume</p>
                <p className="font-display text-2xl font-bold tabular-nums text-ivory mt-1.5">
                  {formatMoney(insight.metrics.procurementVolumeMinor, insight.currency)}
                </p>
                <p className="text-xs text-muted mt-1">{insight.metrics.totalOrders} orders recorded</p>
              </div>
              <div className="p-4 border-t-2 border-t-cobalt">
                <p className="text-xs font-mono text-muted">Branch Stock Valuation</p>
                <p className="font-display text-2xl font-bold tabular-nums text-ivory mt-1.5">
                  {formatMoney(insight.metrics.stockValuationMinor, insight.currency)}
                </p>
                <p className="text-xs text-muted mt-1">
                  {insight.metrics.trackedSkus} SKUs · {insight.metrics.lowStockCount} low stock
                </p>
              </div>
              <div className="p-4 border-t-2 border-t-accent/70">
                <p className="text-xs font-mono text-muted">Open Invoices (Gross)</p>
                <p className="font-display text-2xl font-bold tabular-nums text-ivory mt-1.5">
                  {formatMoney(insight.metrics.outstandingGrossMinor, insight.currency)}
                </p>
                <p className="text-xs text-muted mt-1">{insight.metrics.openInvoices} open invoice(s)</p>
              </div>
              <div className="p-4 border-t-2 border-t-positive">
                <p className="text-xs font-mono text-muted">Deliveries Completed</p>
                <p className="font-display text-2xl font-bold tabular-nums text-ivory mt-1.5">
                  {insight.metrics.deliveredShipments} / {insight.metrics.totalShipments}
                </p>
                <p className="text-xs text-muted mt-1">Manual dispatcher tracking</p>
              </div>
            </div>
          )}

          {/* Quick Actions */}
          <div className="flex flex-wrap gap-2">
            {[
              { label: 'New RFQ / Purchase Order', target: 'trade' as const },
              { label: 'Record Stock Movement', target: 'ops' as const },
              { label: 'Create Shipment', target: 'flow' as const },
              { label: 'Issue Invoice / Pay', target: 'pay' as const },
              { label: 'View Insight Metrics', target: 'insight' as const },
            ].map((act) => (
              <button
                key={act.label}
                type="button"
                onClick={() => onNavigate(act.target)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-hairline bg-graphite text-ivory hover:bg-surface hover:border-accent/60 transition-colors"
              >
                {act.label}
              </button>
            ))}
          </div>

          {/* Monthly Trend Chart */}
          {insight && (
            <AccessibleChart
              title="Monthly Purchasing & Order Volume"
              periodLabel={`Last ${insight.dataPeriod.days} days`}
              unitLabel={insight.currency}
              primaryLabel="Order Value"
              data={insight.monthlyTrend.map((m) => ({
                label: m.month,
                value: m.volume_minor / 100,
                formattedValue: formatMoney(m.volume_minor, insight.currency),
              }))}
            />
          )}

          {/* Two-column operational ledgers */}
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Recent Purchase Orders */}
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ivory">Recent Purchase Orders</h2>
                <button type="button" onClick={() => onNavigate('trade')} className="text-xs text-emerald hover:underline">
                  View all
                </button>
              </div>
              {orders.length === 0 ? (
                <p className="p-4 text-xs text-muted">No purchase orders yet. Start in Trade.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {orders.map((o) => (
                    <div key={String(o.id)} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-medium text-ivory">{String(o.po_number)}</p>
                        <p className="text-muted truncate">
                          {String(o.partyRole) === 'buyer' ? `From ${String(o.supplier_name)}` : `To ${String(o.buyer_name)}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono tabular-nums text-ivory">
                          {formatMoney(Number(o.total_minor), String(o.currency))}
                        </span>
                        <StatusLabel status={String(o.status)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Inventory Alerts */}
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ivory">Inventory Balances &amp; Alerts</h2>
                <button type="button" onClick={() => onNavigate('ops')} className="text-xs text-emerald hover:underline">
                  Manage ledger
                </button>
              </div>
              {balances.length === 0 ? (
                <p className="p-4 text-xs text-muted">No branch inventory balances recorded yet.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {balances.map((b) => (
                    <div key={String(b.id)} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-ivory truncate">{String(b.product_name)}</p>
                        <p className="text-muted">{String(b.branch_name)}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono tabular-nums text-ivory">
                          {formatQty(Number(b.available_milli), String(b.unit) as UnitOfMeasure)}
                        </span>
                        {Number(b.is_low_stock) === 1 && <StatusLabel status="Low Stock" tone="warning" />}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Outstanding Invoices */}
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ivory">Recent Invoices</h2>
                <button type="button" onClick={() => onNavigate('pay')} className="text-xs text-emerald hover:underline">
                  Open Pay
                </button>
              </div>
              {invoices.length === 0 ? (
                <p className="p-4 text-xs text-muted">No invoices generated yet.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {invoices.map((inv) => (
                    <div key={String(inv.id)} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-mono font-medium text-ivory">{String(inv.invoice_number)}</p>
                        <p className="text-muted">PO {String(inv.po_number)}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono tabular-nums text-ivory">
                          {formatMoney(Number(inv.balanceMinor ?? inv.total_minor), String(inv.currency))}
                        </span>
                        <StatusLabel status={String(inv.status)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Deliveries & Branch Summary */}
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ivory">Recent Deliveries &amp; Branches</h2>
                <button type="button" onClick={() => onNavigate('flow')} className="text-xs text-emerald hover:underline">
                  Open Flow
                </button>
              </div>
              {shipments.length === 0 && (insight?.branchSummary.length ?? 0) === 0 ? (
                <p className="p-4 text-xs text-muted">No shipments dispatched yet.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {shipments.map((s) => (
                    <div key={String(s.id)} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-medium text-ivory">{String(s.shipment_number)}</p>
                        <p className="text-muted truncate">{String(s.carrier_name)} · {String(s.delivery_address)}</p>
                      </div>
                      <StatusLabel status={String(s.status)} />
                    </div>
                  ))}
                  {insight?.branchSummary.map((br) => (
                    <div key={br.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs bg-surface/30">
                      <span className="text-muted">
                        Branch <span className="font-mono text-ivory">{br.code}</span> · {br.name}
                      </span>
                      <span className="font-mono tabular-nums text-ivory">
                        {formatMoney(br.valuation_minor, insight.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
