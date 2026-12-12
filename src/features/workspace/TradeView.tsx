import React, { useEffect, useState } from 'react';
import { Heart, Plus, Search } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { formatMoney, majorToMinor } from '../../shared/money.ts';
import { formatQty, toMilli, UNITS_OF_MEASURE, type UnitOfMeasure } from '../../shared/units.ts';
import { getAvailableOrderTransitions, type OrderActorParty, type OrderStatus } from '../../shared/state-machine.ts';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';

type TradeTab = 'suppliers' | 'catalogue' | 'rfqs' | 'orders';

export function TradeView() {
  const { activeOrg, activePermissions, pushToast } = useAuth();
  const [tab, setTab] = useState<TradeTab>('suppliers');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);

  const [suppliers, setSuppliers] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [myProducts, setMyProducts] = useState<Array<Record<string, unknown>>>([]);
  const [rfqs, setRfqs] = useState<Array<Record<string, unknown>>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; code: string }>>([]);

  // Filters
  const [supplierQuery, setSupplierQuery] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Forms
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [prodForm, setProdForm] = useState({
    sku: '',
    name: '',
    category: 'Dry Goods & Grains',
    description: '',
    unit: 'bag' as UnitOfMeasure,
    moq: '5',
    priceMajor: '3200',
    stock: '100',
    bulkMinQty: '',
    bulkPriceMajor: '',
  });

  const [showNewRfq, setShowNewRfq] = useState(false);
  const [rfqForm, setRfqForm] = useState({
    title: '',
    deadline: new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10),
    branchId: '',
    supplierOrgId: '',
    itemName: '',
    productId: '',
    unit: 'bag' as UnitOfMeasure,
    qty: '20',
    notes: '',
  });

  const [quotingRfqId, setQuotingRfqId] = useState<string | null>(null);
  const [quotePrices, setQuotePrices] = useState<Record<string, string>>({});
  const [quoteLeadDays, setQuoteLeadDays] = useState('2');
  const [quoteNotes, setQuoteNotes] = useState('');

  const [showDirectPo, setShowDirectPo] = useState(false);
  const [poForm, setPoForm] = useState({
    supplierOrgId: '',
    branchId: '',
    productId: '',
    itemName: '',
    unit: 'bag' as UnitOfMeasure,
    qty: '10',
    unitPriceMajor: '3200',
    notes: '',
    submitImmediately: true,
  });

  const [transitionReason, setTransitionReason] = useState<Record<string, string>>({});

  async function loadTradeData() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const [supRes, mktRes, myProdRes, rfqRes, ordRes, brRes] = await Promise.all([
        apiRequest<{ suppliers: Array<Record<string, unknown>> }>(
          `/api/trade/suppliers?q=${encodeURIComponent(supplierQuery)}&verifiedOnly=${verifiedOnly}`
        ),
        apiRequest<{ products: Array<Record<string, unknown>> }>('/api/trade/products?scope=marketplace'),
        apiRequest<{ products: Array<Record<string, unknown>> }>('/api/trade/products?scope=mine'),
        apiRequest<{ rfqs: Array<Record<string, unknown>> }>('/api/trade/rfqs'),
        apiRequest<{ orders: Array<Record<string, unknown>> }>('/api/trade/orders'),
        apiRequest<{ branches: Array<{ id: string; name: string; code: string }> }>('/api/organisations/branches'),
      ]);
      setSuppliers(supRes.suppliers);
      setProducts(mktRes.products);
      setMyProducts(myProdRes.products);
      setRfqs(rfqRes.rfqs);
      setOrders(ordRes.orders);
      setBranches(brRes.branches);
      if (brRes.branches[0]) {
        setRfqForm((f) => ({ ...f, branchId: f.branchId || brRes.branches[0].id }));
        setPoForm((f) => ({ ...f, branchId: f.branchId || brRes.branches[0].id }));
      }
      if (supRes.suppliers[0]) {
        const firstSupId = String(supRes.suppliers[0].organisation_id);
        setRfqForm((f) => ({ ...f, supplierOrgId: f.supplierOrgId || firstSupId }));
        setPoForm((f) => ({ ...f, supplierOrgId: f.supplierOrgId || firstSupId }));
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? { message: err.message, referenceId: err.referenceId }
          : { message: 'Unable to load Trade records.' }
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTradeData();
  }, [activeOrg?.id, verifiedOnly]);

  async function handleToggleFav(supplierOrgId: string) {
    try {
      await apiRequest(`/api/trade/suppliers/${supplierOrgId}/favourite`, { method: 'POST' });
      await loadTradeData();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Action failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      const bulkTiers =
        prodForm.bulkMinQty && prodForm.bulkPriceMajor
          ? [
              {
                minQtyMilli: toMilli(prodForm.bulkMinQty),
                unitPriceMinor: majorToMinor(prodForm.bulkPriceMajor, activeOrg!.currency).amountMinor,
              },
            ]
          : [];
      await apiRequest('/api/trade/products', {
        method: 'POST',
        body: {
          sku: prodForm.sku,
          name: prodForm.name,
          category: prodForm.category,
          description: prodForm.description,
          unit: prodForm.unit,
          moqMilli: toMilli(prodForm.moq),
          unitPriceMinor: majorToMinor(prodForm.priceMajor, activeOrg!.currency).amountMinor,
          currency: activeOrg!.currency,
          availableStockMilli: toMilli(prodForm.stock),
          bulkTiers,
          isPublished: true,
        },
      });
      setShowNewProduct(false);
      setProdForm((f) => ({ ...f, sku: '', name: '', description: '' }));
      pushToast({ tone: 'success', title: 'Product published to catalogue' });
      await loadTradeData();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Could not publish product', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleCreateRfq(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/trade/rfqs', {
        method: 'POST',
        body: {
          title: rfqForm.title,
          deadline: rfqForm.deadline,
          branchId: rfqForm.branchId,
          invitedSupplierOrgIds: [rfqForm.supplierOrgId],
          notes: rfqForm.notes,
          saveAsDraft: false,
          items: [
            {
              productId: rfqForm.productId || undefined,
              itemName: rfqForm.itemName,
              unit: rfqForm.unit,
              qtyMilli: toMilli(rfqForm.qty),
            },
          ],
        },
      });
      setShowNewRfq(false);
      setRfqForm((f) => ({ ...f, title: '', itemName: '' }));
      pushToast({ tone: 'success', title: 'RFQ sent to supplier' });
      await loadTradeData();
    } catch (err) {
      pushToast({ tone: 'error', title: 'RFQ failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleSubmitQuote(rfq: Record<string, unknown>) {
    try {
      const items = rfq.items as Array<{ id: string; qty_milli: number }>;
      await apiRequest('/api/trade/quotations', {
        method: 'POST',
        body: {
          rfqId: String(rfq.id),
          validUntil: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10),
          leadTimeDays: Number(quoteLeadDays) || 2,
          notes: quoteNotes,
          items: items.map((it) => ({
            rfqItemId: it.id,
            unitPriceMinor: majorToMinor(quotePrices[it.id] || '100', activeOrg!.currency).amountMinor,
            availableQtyMilli: it.qty_milli,
          })),
        },
      });
      setQuotingRfqId(null);
      pushToast({ tone: 'success', title: 'Quotation submitted to buyer' });
      await loadTradeData();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Quotation failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleAwardQuote(rfqId: string, quotationId: string) {
    try {
      await apiRequest(`/api/trade/rfqs/${rfqId}/award/${quotationId}`, { method: 'POST' });
      pushToast({ tone: 'success', title: 'Quotation awarded & Purchase Order submitted' });
      setTab('orders');
      await loadTradeData();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Award failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    try {
      const idemKey = `po-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await apiRequest('/api/trade/orders', {
        method: 'POST',
        idempotencyKey: idemKey,
        body: {
          supplierOrgId: poForm.supplierOrgId,
          branchId: poForm.branchId,
          notes: poForm.notes,
          submitImmediately: poForm.submitImmediately,
          items: [
            {
              productId: poForm.productId || undefined,
              itemName: poForm.itemName,
              unit: poForm.unit,
              qtyMilli: toMilli(poForm.qty),
              unitPriceMinor: majorToMinor(poForm.unitPriceMajor, activeOrg!.currency).amountMinor,
            },
          ],
        },
      });
      setShowDirectPo(false);
      pushToast({ tone: 'success', title: 'Purchase order created' });
      await loadTradeData();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Order failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleOrderTransition(orderId: string, toStatus: OrderStatus) {
    try {
      await apiRequest(`/api/trade/orders/${orderId}/transition`, {
        method: 'POST',
        body: { toStatus, reason: transitionReason[orderId] ?? undefined },
      });
      pushToast({ tone: 'success', title: `Order transitioned to ${toStatus}` });
      await loadTradeData();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Transition rejected',
        detail: err instanceof ApiClientError ? err.message : 'Invalid state transition',
      });
    }
  }

  if (!activeOrg) return null;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Trade']}
        title="MTAANEX Trade"
        subtitle="Supplier discovery, product catalogues, RFQs, side-by-side quotations, and state-governed purchase orders."
        action={
          tab === 'catalogue' && activeOrg.isSupplier && activePermissions.has('products.write') ? (
            <button
              type="button"
              onClick={() => setShowNewProduct((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald hover:bg-emerald-hover"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Catalogue Product
            </button>
          ) : tab === 'rfqs' && activePermissions.has('rfqs.write') ? (
            <button
              type="button"
              onClick={() => setShowNewRfq((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald hover:bg-emerald-hover"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              New RFQ
            </button>
          ) : (
            activePermissions.has('orders.create') && (
              <button
                type="button"
                onClick={() => {
                  setTab('orders');
                  setShowDirectPo((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald hover:bg-emerald-hover"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Create Purchase Order
              </button>
            )
          )
        }
      />

      {/* Segmented Tabs */}
      <div className="flex flex-wrap gap-1 p-1 rounded-md bg-graphite border border-hairline mb-6 w-fit">
        {[
          { id: 'suppliers' as const, label: 'Supplier Directory' },
          { id: 'catalogue' as const, label: 'Product Catalogue' },
          { id: 'rfqs' as const, label: `RFQs & Quotations (${rfqs.length})` },
          { id: 'orders' as const, label: `Purchase Orders (${orders.length})` },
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
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadTradeData} />
      ) : (
        <>
          {/* SUPPLIER DIRECTORY */}
          {tab === 'suppliers' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" aria-hidden="true" />
                  <input
                    type="text"
                    value={supplierQuery}
                    onChange={(e) => setSupplierQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadTradeData()}
                    placeholder="Search suppliers by name or category..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-graphite border border-hairline text-ivory"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-ivory px-3 py-2 rounded-md border border-hairline bg-graphite">
                  <input
                    type="checkbox"
                    checked={verifiedOnly}
                    onChange={(e) => setVerifiedOnly(e.target.checked)}
                  />
                  Verified suppliers only
                </label>
                <button
                  type="button"
                  onClick={loadTradeData}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-hairline bg-surface text-ivory"
                >
                  Apply Filter
                </button>
              </div>

              {suppliers.length === 0 ? (
                <EmptyState
                  title="No matching suppliers found"
                  description="Try clearing filters, or register a supplier organisation to publish products in this environment."
                />
              ) : (
                <div className="border border-hairline bg-graphite rounded-lg overflow-hidden divide-y divide-hairline">
                  {suppliers.map((s) => (
                    <div key={String(s.organisation_id)} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-ivory">{String(s.name)}</h3>
                          <StatusLabel status={String(s.verification_status)} />
                        </div>
                        <p className="text-xs text-muted mt-1">
                          {String(s.business_category)} · {String(s.region)} · Lead time {String(s.lead_time_days)}d · {String(s.product_count)} SKU(s)
                        </p>
                        <p className="text-xs text-muted mt-0.5">{String(s.headline)}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleFav(String(s.organisation_id))}
                          aria-label="Toggle favourite supplier"
                          className={`p-2 rounded-md border border-hairline ${
                            Number(s.is_favourite) === 1 ? 'text-emerald border-emerald/40 bg-emerald/10' : 'text-muted bg-surface'
                          }`}
                        >
                          <Heart className="w-4 h-4" />
                        </button>
                        {activePermissions.has('rfqs.write') && (
                          <button
                            type="button"
                            onClick={() => {
                              setRfqForm((f) => ({ ...f, supplierOrgId: String(s.organisation_id) }));
                              setTab('rfqs');
                              setShowNewRfq(true);
                            }}
                            className="px-3 py-2 text-xs font-medium rounded-md border border-hairline bg-surface text-ivory hover:border-hairline-strong"
                          >
                            Request Quote
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PRODUCT CATALOGUE */}
          {tab === 'catalogue' && (
            <div className="space-y-6">
              {showNewProduct && (
                <form onSubmit={handleCreateProduct} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-ivory">Publish New Supplier SKU</h3>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">SKU Code</label>
                      <input
                        required
                        value={prodForm.sku}
                        onChange={(e) => setProdForm((f) => ({ ...f, sku: e.target.value }))}
                        placeholder="SKU-MZ-24"
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-muted mb-1">Product Name</label>
                      <input
                        required
                        value={prodForm.name}
                        onChange={(e) => setProdForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder="Fortified Maize Flour 24x2kg Bale"
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">Category</label>
                      <input
                        required
                        value={prodForm.category}
                        onChange={(e) => setProdForm((f) => ({ ...f, category: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Unit</label>
                      <select
                        value={prodForm.unit}
                        onChange={(e) => setProdForm((f) => ({ ...f, unit: e.target.value as UnitOfMeasure }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {UNITS_OF_MEASURE.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Unit Price ({activeOrg.currency})</label>
                      <input
                        required
                        value={prodForm.priceMajor}
                        onChange={(e) => setProdForm((f) => ({ ...f, priceMajor: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">MOQ / Available Stock</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          required
                          value={prodForm.moq}
                          onChange={(e) => setProdForm((f) => ({ ...f, moq: e.target.value }))}
                          title="Minimum order quantity"
                          className="w-full px-2 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                        />
                        <input
                          required
                          value={prodForm.stock}
                          onChange={(e) => setProdForm((f) => ({ ...f, stock: e.target.value }))}
                          title="Available stock"
                          className="w-full px-2 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                      Publish Product
                    </button>
                    <button type="button" onClick={() => setShowNewProduct(false)} className="px-4 py-2 text-xs rounded-md border border-hairline bg-surface text-muted">
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {activeOrg.isSupplier && (
                <section>
                  <h3 className="text-sm font-semibold text-ivory mb-3">Your Published Catalogue ({myProducts.length})</h3>
                  {myProducts.length === 0 ? (
                    <EmptyState
                      title="No products in your supplier catalogue"
                      description="Add your first SKU with unit of measure, MOQ, and pricing so buyers can request quotes or place orders."
                    />
                  ) : (
                    <div className="border border-hairline bg-graphite rounded-lg overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-hairline text-muted">
                            <th className="py-2.5 px-4">SKU</th>
                            <th className="py-2.5 px-4">Product</th>
                            <th className="py-2.5 px-4">MOQ</th>
                            <th className="py-2.5 px-4">Available</th>
                            <th className="py-2.5 px-4 text-right">Unit Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline">
                          {myProducts.map((p) => (
                            <tr key={String(p.id)}>
                              <td className="py-2.5 px-4 font-mono text-muted">{String(p.sku)}</td>
                              <td className="py-2.5 px-4 text-ivory font-medium">{String(p.name)}</td>
                              <td className="py-2.5 px-4 tabular-nums">{formatQty(Number(p.moq_milli), String(p.unit) as UnitOfMeasure)}</td>
                              <td className="py-2.5 px-4 tabular-nums">{formatQty(Number(p.available_stock_milli), String(p.unit) as UnitOfMeasure)}</td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ivory">
                                {formatMoney(Number(p.unit_price_minor), String(p.currency))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              <section>
                <h3 className="text-sm font-semibold text-ivory mb-3">Network Marketplace Catalogue ({products.length})</h3>
                {products.length === 0 ? (
                  <EmptyState
                    title="No published products in this environment yet"
                    description="Suppliers can publish products in their catalogue to appear here."
                  />
                ) : (
                  <div className="border border-hairline bg-graphite rounded-lg overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted">
                          <th className="py-2.5 px-4">Product</th>
                          <th className="py-2.5 px-4">Supplier</th>
                          <th className="py-2.5 px-4">MOQ</th>
                          <th className="py-2.5 px-4 text-right">Price</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {products.map((p) => (
                          <tr key={String(p.id)}>
                            <td className="py-2.5 px-4">
                              <p className="text-ivory font-medium">{String(p.name)}</p>
                              <p className="font-mono text-[11px] text-muted">{String(p.sku)} · {String(p.category)}</p>
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="text-ivory">{String(p.supplier_name)}</span>
                            </td>
                            <td className="py-2.5 px-4 tabular-nums">{formatQty(Number(p.moq_milli), String(p.unit) as UnitOfMeasure)}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ivory">
                              {formatMoney(Number(p.unit_price_minor), String(p.currency))}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {activePermissions.has('orders.create') && String(p.organisation_id) !== activeOrg.id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPoForm((f) => ({
                                      ...f,
                                      supplierOrgId: String(p.organisation_id),
                                      productId: String(p.id),
                                      itemName: String(p.name),
                                      unit: String(p.unit) as UnitOfMeasure,
                                      qty: String(Number(p.moq_milli) / 1000),
                                      unitPriceMajor: (Number(p.unit_price_minor) / 100).toFixed(2),
                                    }));
                                    setTab('orders');
                                    setShowDirectPo(true);
                                  }}
                                  className="px-2.5 py-1.5 rounded-md border border-hairline bg-surface text-ivory hover:border-emerald"
                                >
                                  Order
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* RFQS & QUOTATIONS */}
          {tab === 'rfqs' && (
            <div className="space-y-6">
              {showNewRfq && (
                <form onSubmit={handleCreateRfq} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-ivory">Create Request for Quotation</h3>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-muted mb-1">RFQ Title</label>
                      <input
                        required
                        value={rfqForm.title}
                        onChange={(e) => setRfqForm((f) => ({ ...f, title: e.target.value }))}
                        placeholder="Monthly Maize & Cooking Oil Restock"
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Deadline</label>
                      <input
                        type="date"
                        required
                        value={rfqForm.deadline}
                        onChange={(e) => setRfqForm((f) => ({ ...f, deadline: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">Invite Supplier</label>
                      <select
                        required
                        value={rfqForm.supplierOrgId}
                        onChange={(e) => setRfqForm((f) => ({ ...f, supplierOrgId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        <option value="">Select supplier...</option>
                        {suppliers.map((s) => (
                          <option key={String(s.organisation_id)} value={String(s.organisation_id)}>
                            {String(s.name)} ({String(s.verification_status)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Receiving Branch</label>
                      <select
                        required
                        value={rfqForm.branchId}
                        onChange={(e) => setRfqForm((f) => ({ ...f, branchId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.code} — {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">Line Item Name</label>
                      <input
                        required
                        value={rfqForm.itemName}
                        onChange={(e) => setRfqForm((f) => ({ ...f, itemName: e.target.value }))}
                        placeholder="Maize Meal 24x2kg Bale"
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Unit</label>
                      <select
                        value={rfqForm.unit}
                        onChange={(e) => setRfqForm((f) => ({ ...f, unit: e.target.value as UnitOfMeasure }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {UNITS_OF_MEASURE.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Quantity</label>
                      <input
                        required
                        value={rfqForm.qty}
                        onChange={(e) => setRfqForm((f) => ({ ...f, qty: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                      Send RFQ
                    </button>
                    <button type="button" onClick={() => setShowNewRfq(false)} className="px-4 py-2 text-xs rounded-md border border-hairline bg-surface text-muted">
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {rfqs.length === 0 ? (
                <EmptyState
                  title="No RFQs yet"
                  description="Buyers create RFQs inviting suppliers to quote; invited suppliers see open RFQs here and submit pricing."
                />
              ) : (
                <div className="space-y-4">
                  {rfqs.map((r) => {
                    const rfqId = String(r.id);
                    const isBuyer = String(r.buyer_org_id) === activeOrg.id;
                    const items = r.items as Array<{ id: string; item_name: string; unit: string; qty_milli: number }>;
                    const quotes = r.quotations as Array<{
                      id: string;
                      supplier_name: string;
                      status: string;
                      lead_time_days: number;
                      total_minor: number;
                      currency: string;
                      notes: string;
                    }>;
                    return (
                      <div key={rfqId} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-mono text-muted">
                              {String(r.rfq_number)} · Buyer: {String(r.buyer_name)} · Deadline: {String(r.deadline)}
                            </p>
                            <h3 className="font-display text-base font-semibold text-ivory mt-1">{String(r.title)}</h3>
                          </div>
                          <StatusLabel status={String(r.status)} />
                        </div>

                        <div className="text-xs text-muted border-t border-hairline pt-3">
                          {items.map((it) => (
                            <p key={it.id}>
                              • {it.item_name} — <span className="font-mono text-ivory">{formatQty(it.qty_milli, it.unit as UnitOfMeasure)}</span>
                            </p>
                          ))}
                        </div>

                        {/* Supplier submit quote button */}
                        {!isBuyer && String(r.status) === 'Open' && activePermissions.has('quotations.write') && (
                          <div>
                            {quotingRfqId === rfqId ? (
                              <div className="border border-hairline bg-surface rounded-md p-4 space-y-3">
                                <p className="text-xs font-semibold text-ivory">Submit Supplier Quotation</p>
                                {items.map((it) => (
                                  <div key={it.id} className="flex items-center justify-between gap-3">
                                    <span className="text-xs text-ivory">{it.item_name} (per {it.unit})</span>
                                    <input
                                      type="text"
                                      placeholder="Unit price"
                                      value={quotePrices[it.id] ?? ''}
                                      onChange={(e) => setQuotePrices((p) => ({ ...p, [it.id]: e.target.value }))}
                                      className="w-36 px-2.5 py-1.5 text-xs font-mono rounded-md bg-graphite border border-hairline text-ivory"
                                    />
                                  </div>
                                ))}
                                <div className="grid sm:grid-cols-2 gap-3">
                                  <input
                                    type="number"
                                    value={quoteLeadDays}
                                    onChange={(e) => setQuoteLeadDays(e.target.value)}
                                    placeholder="Lead time (days)"
                                    className="px-2.5 py-1.5 text-xs rounded-md bg-graphite border border-hairline text-ivory"
                                  />
                                  <input
                                    type="text"
                                    value={quoteNotes}
                                    onChange={(e) => setQuoteNotes(e.target.value)}
                                    placeholder="Terms / validity notes"
                                    className="px-2.5 py-1.5 text-xs rounded-md bg-graphite border border-hairline text-ivory"
                                  />
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitQuote(r)}
                                    className="px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald text-on-emerald"
                                  >
                                    Submit Quotation
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setQuotingRfqId(null)}
                                    className="px-3 py-1.5 text-xs rounded-md border border-hairline text-muted"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setQuotingRfqId(rfqId)}
                                className="px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald"
                              >
                                Submit Quotation
                              </button>
                            )}
                          </div>
                        )}

                        {/* Quotations Comparison */}
                        {quotes.length > 0 && (
                          <div className="border-t border-hairline pt-3">
                            <p className="text-xs font-semibold text-ivory mb-2">
                              {isBuyer ? 'Received Quotations (Side-by-Side)' : 'Your Submitted Quotation'}
                            </p>
                            <div className="grid sm:grid-cols-2 gap-3">
                              {quotes.map((q) => (
                                <div key={q.id} className="border border-hairline bg-surface rounded-md p-3 flex items-center justify-between gap-3">
                                  <div>
                                    <p className="text-xs font-semibold text-ivory">{q.supplier_name}</p>
                                    <p className="text-xs font-mono tabular-nums text-emerald mt-0.5">
                                      {formatMoney(q.total_minor, q.currency)} · {q.lead_time_days}d lead
                                    </p>
                                    {q.notes && <p className="text-[11px] text-muted mt-0.5">{q.notes}</p>}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <StatusLabel status={q.status} />
                                    {isBuyer && String(r.status) === 'Open' && q.status === 'Submitted' && activePermissions.has('orders.create') && (
                                      <button
                                        type="button"
                                        onClick={() => handleAwardQuote(rfqId, q.id)}
                                        className="px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald text-on-emerald"
                                      >
                                        Accept &amp; Issue PO
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* PURCHASE ORDERS */}
          {tab === 'orders' && (
            <div className="space-y-6">
              {showDirectPo && (
                <form onSubmit={handleCreatePo} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                  <h3 className="font-display text-base font-semibold text-ivory">Create Purchase Order</h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-muted mb-1">Supplier</label>
                      <select
                        required
                        value={poForm.supplierOrgId}
                        onChange={(e) => setPoForm((f) => ({ ...f, supplierOrgId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        <option value="">Select supplier...</option>
                        {suppliers.map((s) => (
                          <option key={String(s.organisation_id)} value={String(s.organisation_id)}>
                            {String(s.name)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Destination Branch</label>
                      <select
                        required
                        value={poForm.branchId}
                        onChange={(e) => setPoForm((f) => ({ ...f, branchId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.code} — {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-muted mb-1">Item Name</label>
                      <input
                        required
                        value={poForm.itemName}
                        onChange={(e) => setPoForm((f) => ({ ...f, itemName: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Quantity ({poForm.unit})</label>
                      <input
                        required
                        value={poForm.qty}
                        onChange={(e) => setPoForm((f) => ({ ...f, qty: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">Unit Price ({activeOrg.currency})</label>
                      <input
                        required
                        value={poForm.unitPriceMajor}
                        onChange={(e) => setPoForm((f) => ({ ...f, unitPriceMajor: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-ivory">
                    <input
                      type="checkbox"
                      checked={poForm.submitImmediately}
                      onChange={(e) => setPoForm((f) => ({ ...f, submitImmediately: e.target.checked }))}
                    />
                    Submit immediately to supplier (otherwise save as Draft)
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                      Save Purchase Order
                    </button>
                    <button type="button" onClick={() => setShowDirectPo(false)} className="px-4 py-2 text-xs rounded-md border border-hairline bg-surface text-muted">
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {orders.length === 0 ? (
                <EmptyState
                  title="No purchase orders yet"
                  description="Award an RFQ quotation or create a purchase order directly."
                />
              ) : (
                <div className="space-y-4">
                  {orders.map((o) => {
                    const orderId = String(o.id);
                    const status = String(o.status) as OrderStatus;
                    const party = String(o.partyRole) as OrderActorParty;
                    const available = getAvailableOrderTransitions(status, party);
                    const items = o.items as Array<{
                      id: string;
                      item_name: string;
                      unit: string;
                      qty_milli: number;
                      unit_price_minor: number;
                      line_total_minor: number;
                    }>;

                    return (
                      <div key={orderId} className="border border-hairline bg-graphite rounded-lg p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-mono text-muted">
                              {String(o.po_number)} · Role: {party} · Branch: {String(o.branch_name)}
                            </p>
                            <h3 className="text-sm font-semibold text-ivory mt-0.5">
                              Buyer: {String(o.buyer_name)} → Supplier: {String(o.supplier_name)}
                            </h3>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-sm font-semibold tabular-nums text-ivory">
                              {formatMoney(Number(o.total_minor), String(o.currency))}
                            </span>
                            <StatusLabel status={status} />
                          </div>
                        </div>

                        <div className="border-t border-hairline pt-2.5 text-xs text-muted space-y-1">
                          {items.map((it) => (
                            <div key={it.id} className="flex justify-between gap-2">
                              <span>
                                {it.item_name} ({formatQty(it.qty_milli, it.unit as UnitOfMeasure)})
                              </span>
                              <span className="font-mono tabular-nums text-ivory">
                                {formatMoney(it.line_total_minor, String(o.currency))}
                              </span>
                            </div>
                          ))}
                        </div>

                        {Number(o.is_demo) === 0 && (
                          <div className="border-t border-hairline pt-3 flex flex-wrap items-center gap-2">
                            {available.some((r) => r.requiresReason) && (
                              <input
                                type="text"
                                placeholder="Reason (required for reject/cancel/dispute)"
                                value={transitionReason[orderId] ?? ''}
                                onChange={(e) => setTransitionReason((prev) => ({ ...prev, [orderId]: e.target.value }))}
                                className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-hairline text-ivory min-w-[240px]"
                              />
                            )}
                            {available.map((rule) => (
                              <button
                                key={rule.to}
                                type="button"
                                onClick={() => handleOrderTransition(orderId, rule.to)}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                                  rule.to === 'Accepted' || rule.to === 'Submitted' || rule.to === 'Completed'
                                    ? 'bg-emerald text-on-emerald'
                                    : rule.to === 'Rejected' || rule.to === 'Cancelled' || rule.to === 'Disputed'
                                    ? 'border border-danger/40 bg-danger/10 text-danger'
                                    : 'border border-hairline bg-surface text-ivory'
                                }`}
                              >
                                Mark {rule.to}
                              </button>
                            ))}
                            {party === 'buyer' && activePermissions.has('orders.create') && items[0] && (
                              <button
                                type="button"
                                onClick={() => {
                                  const first = items[0] as {
                                    product_id?: string | null;
                                    item_name: string;
                                    unit: string;
                                    qty_milli: number;
                                    unit_price_minor: number;
                                  };
                                  const currentProd = first.product_id
                                    ? products.find((p) => String(p.id) === first.product_id)
                                    : undefined;
                                  const currentPriceMinor = currentProd
                                    ? Number(currentProd.unit_price_minor)
                                    : first.unit_price_minor;
                                  if (currentProd && currentPriceMinor !== first.unit_price_minor) {
                                    pushToast({
                                      tone: 'info',
                                      title: 'Catalogue price changed',
                                      detail: `Unit price updated from ${formatMoney(first.unit_price_minor, String(o.currency))} to ${formatMoney(currentPriceMinor, String(o.currency))}.`,
                                    });
                                  }
                                  setPoForm({
                                    supplierOrgId: String(o.supplier_org_id),
                                    branchId: String(o.branch_id),
                                    productId: first.product_id ?? '',
                                    itemName: first.item_name,
                                    unit: first.unit as UnitOfMeasure,
                                    qty: String(first.qty_milli / 1000),
                                    unitPriceMajor: (currentPriceMinor / 100).toFixed(2),
                                    notes: `Repeat of ${String(o.po_number)}`,
                                    submitImmediately: false,
                                  });
                                  setShowDirectPo(true);
                                }}
                                className="px-3 py-1.5 text-xs font-medium rounded-md border border-hairline bg-surface text-ivory hover:border-emerald"
                              >
                                Repeat Order
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
