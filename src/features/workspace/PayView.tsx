import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { t } from '../../shared/i18n.ts';
import { formatMoney, majorToMinor } from '../../shared/money.ts';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';

export function PayView() {
  const { activeOrg, activePermissions, locale, isOnline, pushToast } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);

  const [selectedPoId, setSelectedPoId] = useState('');
  const [payForm, setPayForm] = useState({
    invoiceId: '',
    method: 'mpesa_sandbox' as 'mpesa_sandbox' | 'bank_reference' | 'cash_reference',
    amountMajor: '',
    phoneNumber: '+254712345678',
    externalReference: '',
  });
  const [reconcileReason, setReconcileReason] = useState<Record<string, string>>({});

  async function loadPay() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const [invRes, payRes, ordRes] = await Promise.all([
        apiRequest<{ invoices: Array<Record<string, unknown>> }>('/api/pay/invoices?limit=50'),
        apiRequest<{ payments: Array<Record<string, unknown>> }>('/api/pay/payments?limit=50'),
        apiRequest<{ orders: Array<Record<string, unknown>> }>('/api/trade/orders?limit=50'),
      ]);
      setInvoices(invRes.invoices);
      setPayments(payRes.payments);
      setOrders(ordRes.orders);
      if (ordRes.orders[0]) {
        setSelectedPoId((prev) => prev || String(ordRes.orders[0].id));
      }
      if (invRes.invoices[0]) {
        const firstInv = invRes.invoices[0];
        setPayForm((f) => ({
          ...f,
          invoiceId: f.invoiceId || String(firstInv.id),
          amountMajor: f.amountMajor || (Number(firstInv.balanceMinor ?? firstInv.total_minor) / 100).toFixed(2),
        }));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? { message: err.message, referenceId: err.referenceId } : { message: 'Failed to load Pay ledger.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPay();
  }, [activeOrg?.id]);

  async function handleGenerateInvoice() {
    if (!selectedPoId) return;
    try {
      const idemKey = `inv-${selectedPoId}`;
      await apiRequest('/api/pay/invoices', {
        method: 'POST',
        idempotencyKey: idemKey,
        body: { purchaseOrderId: selectedPoId, dueDays: 14, taxRateBps: 1600, issueImmediately: true },
      });
      pushToast({ tone: 'success', title: 'Invoice issued' });
      await loadPay();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Invoice error', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleInitiatePayment(e: React.FormEvent) {
    e.preventDefault();
    try {
      const idemKey = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await apiRequest('/api/pay/payments/initiate', {
        method: 'POST',
        idempotencyKey: idemKey,
        body: {
          invoiceId: payForm.invoiceId,
          method: payForm.method,
          amountMinor: majorToMinor(payForm.amountMajor, activeOrg!.currency).amountMinor,
          phoneNumber: payForm.method === 'mpesa_sandbox' ? payForm.phoneNumber : undefined,
          externalReference: payForm.externalReference || undefined,
        },
      });
      pushToast({ tone: 'success', title: 'Payment record initiated' });
      await loadPay();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Payment initiation failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleSandboxConfirm(paymentId: string) {
    try {
      await apiRequest(`/api/pay/payments/${paymentId}/sandbox-confirm`, { method: 'POST' });
      pushToast({ tone: 'success', title: 'Sandbox callback verified & payment Confirmed' });
      await loadPay();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Sandbox confirm failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleReconcile(paymentId: string, invoiceId: string, status: 'matched' | 'disputed') {
    const reason = reconcileReason[paymentId] || '';
    try {
      await apiRequest('/api/pay/reconcile', {
        method: 'POST',
        body: { paymentId, invoiceId, status, reason },
      });
      pushToast({ tone: 'success', title: `Reconciliation recorded (${status})` });
      await loadPay();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Reconciliation failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  if (!activeOrg) return null;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Pay']}
        title="MTAANEX Pay"
        subtitle="Minor-unit invoicing, M-Pesa Daraja Sandbox adapter, append-only payment events, and audited reconciliation."
      />

      {/* Non-live Sandbox Banner */}
      <div role="status" className="border border-warning/40 bg-warning/10 rounded-lg p-3.5 mb-6 flex items-start gap-2.5 text-xs text-ivory">
        <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
        <span>{t('common.sandboxPayBanner', locale)}</span>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadPay} />
      ) : (
        <div className="space-y-6">
          {/* Generate Invoice from PO */}
          {activePermissions.has('invoices.issue') && !activeOrg.isDemo && orders.length > 0 && (
            <div className="border border-hairline bg-graphite rounded-lg p-4 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs text-muted mb-1">Generate Invoice from Purchase Order</label>
                <select
                  value={selectedPoId}
                  onChange={(e) => setSelectedPoId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                >
                  {orders.map((o) => (
                    <option key={String(o.id)} value={String(o.id)}>
                      {String(o.po_number)} · {formatMoney(Number(o.total_minor), String(o.currency))} ({String(o.status)})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={!isOnline}
                onClick={handleGenerateInvoice}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Issue Invoice
              </button>
            </div>
          )}

          {/* Invoices Table */}
          <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-hairline">
              <h2 className="text-sm font-semibold text-ivory">Invoices &amp; Ageing</h2>
            </div>
            {invoices.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="No invoices generated yet"
                  description="Issue an invoice from a purchase order above to begin payment tracking and reconciliation."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-hairline text-muted">
                      <th className="py-2.5 px-4">Invoice</th>
                      <th className="py-2.5 px-4">Counterparty</th>
                      <th className="py-2.5 px-4">Due Date</th>
                      <th className="py-2.5 px-4 text-right">Total</th>
                      <th className="py-2.5 px-4 text-right">Confirmed Paid</th>
                      <th className="py-2.5 px-4 text-right">Balance Due</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {invoices.map((inv) => (
                      <tr key={String(inv.id)}>
                        <td className="py-2.5 px-4 font-mono text-ivory">{String(inv.invoice_number)}</td>
                        <td className="py-2.5 px-4 text-muted">
                          {String(inv.issuer_name)} → {String(inv.payer_name)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-muted">{String(inv.due_date).slice(0, 10)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ivory">
                          {formatMoney(Number(inv.total_minor), String(inv.currency))}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald">
                          {formatMoney(Number(inv.confirmedPaidMinor ?? 0), String(inv.currency))}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-ivory">
                          {formatMoney(Number(inv.balanceMinor ?? inv.total_minor), String(inv.currency))}
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusLabel status={String(inv.status)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Initiate Payment */}
          {activePermissions.has('payments.initiate') && !activeOrg.isDemo && invoices.length > 0 && (
            <form onSubmit={handleInitiatePayment} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-ivory">
                Initiate Payment (M-Pesa Sandbox or Manual Reference)
              </h3>
              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Invoice</label>
                  <select
                    required
                    value={payForm.invoiceId}
                    onChange={(e) => setPayForm((f) => ({ ...f, invoiceId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  >
                    {invoices.map((inv) => (
                      <option key={String(inv.id)} value={String(inv.id)}>
                        {String(inv.invoice_number)} (Due: {formatMoney(Number(inv.balanceMinor ?? inv.total_minor), String(inv.currency))})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Channel</label>
                  <select
                    value={payForm.method}
                    onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value as 'mpesa_sandbox' | 'bank_reference' | 'cash_reference' }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  >
                    <option value="mpesa_sandbox">M-Pesa Daraja (Sandbox)</option>
                    <option value="bank_reference">Manual Bank Transfer Ref</option>
                    <option value="cash_reference">Manual Cash / Till Receipt</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Amount ({activeOrg.currency})</label>
                  <input
                    required
                    value={payForm.amountMajor}
                    onChange={(e) => setPayForm((f) => ({ ...f, amountMajor: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                {payForm.method === 'mpesa_sandbox' ? (
                  <div>
                    <label className="block text-xs text-muted mb-1">M-Pesa Phone (+254)</label>
                    <input
                      required
                      value={payForm.phoneNumber}
                      onChange={(e) => setPayForm((f) => ({ ...f, phoneNumber: e.target.value }))}
                      className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-muted mb-1">External Reference</label>
                    <input
                      required
                      value={payForm.externalReference}
                      onChange={(e) => setPayForm((f) => ({ ...f, externalReference: e.target.value }))}
                      placeholder="e.g. EFT-99281"
                      className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                    />
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={!isOnline}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald disabled:opacity-50"
              >
                Initiate Payment Record
              </button>
            </form>
          )}

          {/* Payments & Reconciliation */}
          <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-hairline">
              <h2 className="text-sm font-semibold text-ivory">Payment Records &amp; Reconciliation Ledger</h2>
            </div>
            {payments.length === 0 ? (
              <p className="p-5 text-xs text-muted">No payment records recorded yet.</p>
            ) : (
              <div className="divide-y divide-hairline">
                {payments.map((p) => {
                  const payId = String(p.id);
                  const recs = p.reconciliations as Array<{ id: string; status: string; reason: string }>;
                  return (
                    <div key={payId} className="p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-mono text-ivory">
                            {String(p.invoice_number)} · {String(p.provider)} · {String(p.provider_receipt || p.provider_checkout_id || payId)}
                          </p>
                          <p className="text-muted mt-0.5">
                            {Number(p.is_sandbox) === 1 ? 'Sandbox Mode' : 'Live'} · Created {String(p.created_at).slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono tabular-nums text-sm font-semibold text-ivory">
                            {formatMoney(Number(p.amount_minor), String(p.currency))}
                          </span>
                          <StatusLabel status={String(p.status)} />
                        </div>
                      </div>

                      {recs.length > 0 && (
                        <div className="text-muted">
                          Reconciliation: <strong className="text-ivory">{recs[0].status}</strong> — {recs[0].reason}
                        </div>
                      )}

                      {Number(p.is_demo) === 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {String(p.status) === 'Pending' && Number(p.is_sandbox) === 1 && activePermissions.has('payments.reconcile') && (
                            <button
                              type="button"
                              onClick={() => handleSandboxConfirm(payId)}
                              className="px-3 py-1.5 rounded-md bg-emerald text-on-emerald font-semibold"
                            >
                              Verify Sandbox Callback
                            </button>
                          )}

                          {activePermissions.has('payments.reconcile') && (
                            <>
                              <input
                                type="text"
                                placeholder="Reconciliation audit reason"
                                value={reconcileReason[payId] ?? ''}
                                onChange={(e) => setReconcileReason((prev) => ({ ...prev, [payId]: e.target.value }))}
                                className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-ivory min-w-[210px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleReconcile(payId, String(p.invoice_id), 'matched')}
                                className="px-3 py-1.5 rounded-md border border-hairline bg-surface text-ivory"
                              >
                                Match &amp; Reconcile
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReconcile(payId, String(p.invoice_id), 'disputed')}
                                className="px-3 py-1.5 rounded-md border border-danger/40 bg-danger/10 text-danger"
                              >
                                Flag Disputed
                              </button>
                            </>
                          )}
                          {String(p.status) === 'Confirmed' && activePermissions.has('payments.refund') && (
                            <button
                              type="button"
                              onClick={async () => {
                                const reason = reconcileReason[payId]?.trim() || 'Supplier credit / partial return refund';
                                try {
                                  await apiRequest('/api/pay/refunds', {
                                    method: 'POST',
                                    idempotencyKey: `ref-${payId}`,
                                    body: {
                                      paymentId: payId,
                                      amountMinor: Number(p.amount_minor),
                                      reason,
                                    },
                                  });
                                  pushToast({ tone: 'success', title: 'Refund recorded on ledger' });
                                  await loadPay();
                                } catch (err) {
                                  pushToast({
                                    tone: 'error',
                                    title: 'Refund failed',
                                    detail: err instanceof ApiClientError ? err.message : 'Error',
                                  });
                                }
                              }}
                              className="px-3 py-1.5 rounded-md border border-warning/40 bg-warning/10 text-warning"
                            >
                              Issue Refund
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
