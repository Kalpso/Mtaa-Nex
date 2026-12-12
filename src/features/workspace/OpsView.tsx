import React, { useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { formatMoney, majorToMinor } from '../../shared/money.ts';
import { formatQty, toMilli, type UnitOfMeasure } from '../../shared/units.ts';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';

type OpsTab = 'balances' | 'movements' | 'receive' | 'transfers' | 'counts';

export function OpsView() {
  const { activeOrg, activePermissions, pushToast } = useAuth();
  const [tab, setTab] = useState<OpsTab>('balances');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);

  const [balances, setBalances] = useState<Array<Record<string, unknown>>>([]);
  const [movements, setMovements] = useState<Array<Record<string, unknown>>>([]);
  const [transfers, setTransfers] = useState<Array<Record<string, unknown>>>([]);
  const [counts, setCounts] = useState<Array<Record<string, unknown>>>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string; sku: string; unit: string }>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);

  const [movForm, setMovForm] = useState({
    branchId: '',
    productId: '',
    movementType: 'receipt' as 'receipt' | 'issue' | 'adjustment' | 'return',
    qty: '10',
    unitCostMajor: '100',
    reason: '',
  });

  const [trfForm, setTrfForm] = useState({
    fromBranchId: '',
    toBranchId: '',
    productId: '',
    qty: '5',
    notes: '',
  });

  const [countForm, setCountForm] = useState({
    branchId: '',
    productId: '',
    countedQty: '0',
    reason: '',
    applyAdjustment: true,
  });

  async function loadOps() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const [bal, mov, trf, cnt, br, prd, ord] = await Promise.all([
        apiRequest<{ balances: Array<Record<string, unknown>> }>('/api/ops/balances?limit=50'),
        apiRequest<{ movements: Array<Record<string, unknown>> }>('/api/ops/movements?limit=50'),
        apiRequest<{ transfers: Array<Record<string, unknown>> }>('/api/ops/transfers?limit=50'),
        apiRequest<{ counts: Array<Record<string, unknown>> }>('/api/ops/counts'),
        apiRequest<{ branches: Array<{ id: string; name: string; code: string }> }>('/api/organisations/branches'),
        apiRequest<{ products: Array<{ id: string; name: string; sku: string; unit: string }> }>('/api/trade/products?scope=marketplace&limit=100'),
        apiRequest<{ orders: Array<Record<string, unknown>> }>('/api/trade/orders?limit=50'),
      ]);
      setBalances(bal.balances);
      setMovements(mov.movements);
      setTransfers(trf.transfers);
      setCounts(cnt.counts);
      setBranches(br.branches);
      setProducts(prd.products);
      setOrders(ord.orders.filter((o) => String(o.partyRole) === 'buyer' && ['Accepted', 'Processing', 'Partially Fulfilled', 'Dispatched', 'Delivered', 'Completed'].includes(String(o.status))));

      if (br.branches[0]) {
        const b0 = br.branches[0].id;
        const b1 = br.branches[1]?.id ?? br.branches[0].id;
        setMovForm((f) => ({ ...f, branchId: f.branchId || b0 }));
        setTrfForm((f) => ({ ...f, fromBranchId: f.fromBranchId || b0, toBranchId: f.toBranchId || b1 }));
        setCountForm((f) => ({ ...f, branchId: f.branchId || b0 }));
      }
      if (prd.products[0]) {
        const p0 = prd.products[0].id;
        setMovForm((f) => ({ ...f, productId: f.productId || p0 }));
        setTrfForm((f) => ({ ...f, productId: f.productId || p0 }));
        setCountForm((f) => ({ ...f, productId: f.productId || p0 }));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? { message: err.message, referenceId: err.referenceId } : { message: 'Failed to load Ops data.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOps();
  }, [activeOrg?.id]);

  async function handlePostMovement(e: React.FormEvent) {
    e.preventDefault();
    try {
      const sign = movForm.movementType === 'issue' ? -1 : 1;
      const qtyDeltaMilli = sign * toMilli(movForm.qty);
      await apiRequest('/api/ops/movements', {
        method: 'POST',
        body: {
          branchId: movForm.branchId,
          productId: movForm.productId,
          movementType: movForm.movementType,
          qtyDeltaMilli,
          unitCostMinor: movForm.unitCostMajor ? majorToMinor(movForm.unitCostMajor, activeOrg!.currency).amountMinor : undefined,
          reason: movForm.reason,
        },
      });
      setMovForm((f) => ({ ...f, reason: '' }));
      pushToast({ tone: 'success', title: 'Immutable stock movement recorded' });
      await loadOps();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Movement rejected', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleReceiveOrder(order: Record<string, unknown>) {
    try {
      const items = (order.items as Array<{ id: string; product_id: string | null; qty_milli: number; received_qty_milli: number }>)
        .filter((i) => i.product_id && i.qty_milli - i.received_qty_milli > 0);
      if (items.length === 0) {
        pushToast({ tone: 'info', title: 'Nothing left to receive on this PO' });
        return;
      }
      await apiRequest(`/api/ops/orders/${order.id}/receive`, {
        method: 'POST',
        body: {
          branchId: String(order.branch_id),
          items: items.map((i) => ({ poItemId: i.id, receivedQtyMilli: i.qty_milli - i.received_qty_milli })),
          notes: `GRN for ${String(order.po_number)}`,
        },
      });
      pushToast({ tone: 'success', title: 'Goods received into branch ledger' });
      await loadOps();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Receive failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleDispatchTransfer(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/ops/transfers', {
        method: 'POST',
        body: {
          fromBranchId: trfForm.fromBranchId,
          toBranchId: trfForm.toBranchId,
          productId: trfForm.productId,
          qtyMilli: toMilli(trfForm.qty),
          notes: trfForm.notes,
        },
      });
      pushToast({ tone: 'success', title: 'Branch transfer dispatched (in-transit updated)' });
      await loadOps();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Transfer rejected', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleReceiveTransfer(transferId: string) {
    try {
      await apiRequest(`/api/ops/transfers/${transferId}/receive`, { method: 'POST' });
      pushToast({ tone: 'success', title: 'Transfer received at destination branch' });
      await loadOps();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Receive failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleCountSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/ops/counts', {
        method: 'POST',
        body: {
          branchId: countForm.branchId,
          productId: countForm.productId,
          countedQtyMilli: toMilli(countForm.countedQty),
          reason: countForm.reason,
          applyAdjustment: countForm.applyAdjustment,
        },
      });
      setCountForm((f) => ({ ...f, reason: '' }));
      pushToast({ tone: 'success', title: 'Inventory count reconciled' });
      await loadOps();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Count failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  if (!activeOrg) return null;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Ops']}
        title="MTAANEX Ops"
        subtitle="Immutable stock movement ledger, per-branch available balances (on-hand minus reserved), PO goods receiving, and two-step branch transfers."
      />

      <div className="flex flex-wrap gap-1 p-1 rounded-md bg-graphite border border-hairline mb-6 w-fit">
        {[
          { id: 'balances' as const, label: 'Branch Stock Balances' },
          { id: 'movements' as const, label: 'Movements Ledger' },
          { id: 'receive' as const, label: 'Receive PO Goods' },
          { id: 'transfers' as const, label: 'Branch Transfers' },
          { id: 'counts' as const, label: 'Count Reconciliation' },
        ].map((tItem) => (
          <button
            key={tItem.id}
            type="button"
            onClick={() => setTab(tItem.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
              tab === tItem.id ? 'bg-surface text-ivory border border-hairline-strong' : 'text-muted hover:text-ivory'
            }`}
          >
            {tItem.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadOps} />
      ) : (
        <>
          {tab === 'balances' && (
            <div className="space-y-4">
              {balances.length === 0 ? (
                <EmptyState
                  title="No branch stock balances recorded"
                  description="Stock balances are created exclusively through immutable stock movements or PO goods receiving."
                />
              ) : (
                <div className="border border-hairline bg-graphite rounded-lg overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-hairline text-muted">
                        <th className="py-2.5 px-4">Product</th>
                        <th className="py-2.5 px-4">Branch</th>
                        <th className="py-2.5 px-4 text-right">On Hand</th>
                        <th className="py-2.5 px-4 text-right">Reserved</th>
                        <th className="py-2.5 px-4 text-right">Available</th>
                        <th className="py-2.5 px-4 text-right">In Transit</th>
                        <th className="py-2.5 px-4 text-right">Weighted Avg Cost</th>
                        <th className="py-2.5 px-4">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {balances.map((b) => (
                        <tr key={String(b.id)}>
                          <td className="py-2.5 px-4 font-medium text-ivory">{String(b.product_name)}</td>
                          <td className="py-2.5 px-4 text-muted">{String(b.branch_code)} · {String(b.branch_name)}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatQty(Number(b.on_hand_milli), String(b.unit) as UnitOfMeasure)}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatQty(Number(b.reserved_milli), String(b.unit) as UnitOfMeasure)}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-ivory">
                            {formatQty(Number(b.available_milli), String(b.unit) as UnitOfMeasure)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-muted">{formatQty(Number(b.in_transit_milli), String(b.unit) as UnitOfMeasure)}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(Number(b.weighted_avg_cost_minor), String(b.currency))}</td>
                          <td className="py-2.5 px-4">
                            {Number(b.is_low_stock) === 1 ? <StatusLabel status="Low Stock" tone="warning" /> : <StatusLabel status="Healthy" tone="positive" />}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'movements' && (
            <div className="space-y-6">
              {activePermissions.has('stock.adjust') && !activeOrg.isDemo && (
                <form onSubmit={handlePostMovement} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-ivory">Post Authorised Stock Movement</h3>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">Branch</label>
                      <select
                        value={movForm.branchId}
                        onChange={(e) => setMovForm((f) => ({ ...f, branchId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Product SKU</label>
                      <select
                        value={movForm.productId}
                        onChange={(e) => setMovForm((f) => ({ ...f, productId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Movement Type</label>
                      <select
                        value={movForm.movementType}
                        onChange={(e) => setMovForm((f) => ({ ...f, movementType: e.target.value as 'receipt' | 'issue' | 'adjustment' | 'return' }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        <option value="receipt">Receipt (+)</option>
                        <option value="issue">Issue (-)</option>
                        <option value="adjustment">Adjustment (+/-)</option>
                        <option value="return">Return (+)</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">Quantity</label>
                      <input
                        required
                        value={movForm.qty}
                        onChange={(e) => setMovForm((f) => ({ ...f, qty: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Unit Cost ({activeOrg.currency})</label>
                      <input
                        value={movForm.unitCostMajor}
                        onChange={(e) => setMovForm((f) => ({ ...f, unitCostMajor: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Mandatory Audit Reason</label>
                      <input
                        required
                        value={movForm.reason}
                        onChange={(e) => setMovForm((f) => ({ ...f, reason: e.target.value }))}
                        placeholder="e.g. Opening stock count or damaged goods write-off"
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                  </div>
                  <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                    Commit Stock Movement
                  </button>
                </form>
              )}

              <div className="border border-hairline bg-graphite rounded-lg overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-hairline text-muted">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Product / Branch</th>
                      <th className="py-2.5 px-4 text-right">Delta</th>
                      <th className="py-2.5 px-4 text-right">Balance After</th>
                      <th className="py-2.5 px-4">Reason &amp; Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {movements.map((m) => (
                      <tr key={String(m.id)}>
                        <td className="py-2.5 px-4 font-mono text-muted">{String(m.created_at).slice(0, 16).replace('T', ' ')}</td>
                        <td className="py-2.5 px-4 font-mono text-ivory">{String(m.movement_type)}</td>
                        <td className="py-2.5 px-4">
                          <span className="text-ivory font-medium">{String(m.product_name)}</span>
                          <span className="text-muted block">{String(m.branch_name)}</span>
                        </td>
                        <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${Number(m.qty_delta_milli) >= 0 ? 'text-emerald' : 'text-warning'}`}>
                          {Number(m.qty_delta_milli) >= 0 ? '+' : ''}
                          {formatQty(Number(m.qty_delta_milli), String(m.unit) as UnitOfMeasure)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ivory">
                          {formatQty(Number(m.balance_after_on_hand_milli), String(m.unit) as UnitOfMeasure)}
                        </td>
                        <td className="py-2.5 px-4 text-muted">
                          {String(m.reason)} · {String(m.actor_name)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'receive' && (
            <div className="space-y-4">
              {orders.length === 0 ? (
                <EmptyState
                  title="No accepted buyer orders pending receipt"
                  description="Once a supplier accepts a purchase order containing linked catalogue SKUs, receive full or partial goods here."
                />
              ) : (
                orders.map((o) => (
                  <div key={String(o.id)} className="border border-hairline bg-graphite rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-mono text-ivory">{String(o.po_number)} · {String(o.supplier_name)}</p>
                      <p className="text-xs text-muted mt-1">Receiving into branch: {String(o.branch_name)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusLabel status={String(o.status)} />
                      {activePermissions.has('stock.receive') && (
                        <button
                          type="button"
                          onClick={() => handleReceiveOrder(o)}
                          className="px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald"
                        >
                          Receive Remaining Goods
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'transfers' && (
            <div className="space-y-6">
              {activePermissions.has('stock.transfer') && branches.length >= 2 && !activeOrg.isDemo && (
                <form onSubmit={handleDispatchTransfer} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-ivory">Dispatch Branch-to-Branch Transfer</h3>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">From Branch</label>
                      <select
                        value={trfForm.fromBranchId}
                        onChange={(e) => setTrfForm((f) => ({ ...f, fromBranchId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">To Branch</label>
                      <select
                        value={trfForm.toBranchId}
                        onChange={(e) => setTrfForm((f) => ({ ...f, toBranchId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Product</label>
                      <select
                        value={trfForm.productId}
                        onChange={(e) => setTrfForm((f) => ({ ...f, productId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Quantity</label>
                      <input
                        required
                        value={trfForm.qty}
                        onChange={(e) => setTrfForm((f) => ({ ...f, qty: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                  </div>
                  <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                    Dispatch Transfer
                  </button>
                </form>
              )}

              {transfers.length === 0 ? (
                <EmptyState
                  title="No branch transfers yet"
                  description="Add at least two branches in Settings to dispatch and receive two-step stock transfers."
                />
              ) : (
                <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                  {transfers.map((tr) => (
                    <div key={String(tr.id)} className="p-4 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-medium text-ivory">{String(tr.product_name)}</p>
                        <p className="text-muted">
                          {String(tr.from_branch_name)} → {String(tr.to_branch_name)} · {formatQty(Number(tr.qty_milli), String(tr.unit) as UnitOfMeasure)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusLabel status={String(tr.status)} />
                        {String(tr.status) === 'Dispatched' && activePermissions.has('stock.transfer') && (
                          <button
                            type="button"
                            onClick={() => handleReceiveTransfer(String(tr.id))}
                            className="px-3 py-1.5 font-semibold rounded-md bg-emerald text-on-emerald"
                          >
                            Confirm Receipt
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'counts' && (
            <div className="space-y-6">
              {activePermissions.has('stock.reconcile') && !activeOrg.isDemo && (
                <form onSubmit={handleCountSubmit} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-ivory">Record Physical Inventory Count</h3>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <select
                      value={countForm.branchId}
                      onChange={(e) => setCountForm((f) => ({ ...f, branchId: e.target.value }))}
                      className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                    >
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                    </select>
                    <select
                      value={countForm.productId}
                      onChange={(e) => setCountForm((f) => ({ ...f, productId: e.target.value }))}
                      className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                    >
                      {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                    </select>
                    <input
                      required
                      value={countForm.countedQty}
                      onChange={(e) => setCountForm((f) => ({ ...f, countedQty: e.target.value }))}
                      placeholder="Physical count"
                      className="px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                    />
                    <input
                      required
                      value={countForm.reason}
                      onChange={(e) => setCountForm((f) => ({ ...f, reason: e.target.value }))}
                      placeholder="Variance / audit reason"
                      className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                    />
                  </div>
                  <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                    Reconcile Count Variance
                  </button>
                </form>
              )}

              <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                {counts.length === 0 ? (
                  <p className="p-4 text-xs text-muted">No inventory counts logged yet.</p>
                ) : (
                  counts.map((c) => (
                    <div key={String(c.id)} className="p-4 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-medium text-ivory">{String(c.product_name)} ({String(c.branch_name)})</p>
                        <p className="text-muted">{String(c.reason)}</p>
                      </div>
                      <span className="font-mono tabular-nums text-ivory">
                        Expected {Number(c.expected_qty_milli) / 1000} · Counted {Number(c.counted_qty_milli) / 1000} · Variance {Number(c.variance_milli) / 1000}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
