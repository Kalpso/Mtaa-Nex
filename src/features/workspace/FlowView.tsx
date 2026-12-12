import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { SHIPMENT_STATUSES } from '../../shared/schemas.ts';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';

export function FlowView() {
  const { activeOrg, activePermissions, pushToast } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);
  const [shipments, setShipments] = useState<Array<Record<string, unknown>>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [showCreate, setShowCreate] = useState(false);

  const [form, setForm] = useState({
    purchaseOrderId: '',
    carrierName: '',
    driverName: '',
    driverPhone: '',
    vehiclePlate: '',
    pickupLocation: '',
    deliveryAddress: '',
    estimatedWindow: '',
    estimatedWindowSource: '',
  });

  const [eventForms, setEventForms] = useState<
    Record<
      string,
      {
        status: (typeof SHIPMENT_STATUSES)[number];
        locationNote: string;
        notes: string;
        reasonCode: string;
        recipientName: string;
        signatureText: string;
      }
    >
  >({});

  async function loadFlow() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const [shpRes, ordRes] = await Promise.all([
        apiRequest<{ shipments: Array<Record<string, unknown>> }>('/api/flow/shipments?limit=50'),
        apiRequest<{ orders: Array<Record<string, unknown>> }>('/api/trade/orders?limit=50'),
      ]);
      setShipments(shpRes.shipments);
      setOrders(ordRes.orders);
      if (ordRes.orders[0]) {
        setForm((f) => ({ ...f, purchaseOrderId: f.purchaseOrderId || String(ordRes.orders[0].id) }));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? { message: err.message, referenceId: err.referenceId } : { message: 'Failed to load shipments.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFlow();
  }, [activeOrg?.id]);

  async function handleCreateShipment(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/flow/shipments', {
        method: 'POST',
        body: {
          ...form,
          estimatedWindow: form.estimatedWindow || undefined,
          estimatedWindowSource: form.estimatedWindowSource || undefined,
        },
      });
      setShowCreate(false);
      setForm((f) => ({
        ...f,
        carrierName: '',
        driverName: '',
        vehiclePlate: '',
        pickupLocation: '',
        deliveryAddress: '',
        estimatedWindow: '',
        estimatedWindowSource: '',
      }));
      pushToast({ tone: 'success', title: 'Shipment created' });
      await loadFlow();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Shipment creation failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleAddEvent(shipmentId: string) {
    const ev = eventForms[shipmentId];
    if (!ev) return;
    try {
      await apiRequest(`/api/flow/shipments/${shipmentId}/events`, {
        method: 'POST',
        body: {
          status: ev.status,
          locationNote: ev.locationNote,
          notes: ev.notes,
          reasonCode: ev.status === 'Failed' ? ev.reasonCode : undefined,
          recipientName: ev.status === 'Delivered' ? ev.recipientName : undefined,
          signatureText: ev.status === 'Delivered' ? ev.signatureText : undefined,
        },
      });
      pushToast({ tone: 'success', title: `Shipment marked ${ev.status}` });
      await loadFlow();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Update rejected', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  if (!activeOrg) return null;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Flow']}
        title="MTAANEX Flow"
        subtitle="Manual shipment coordination, append-only delivery events, Proof of Delivery, and carrier exception handling."
        action={
          activePermissions.has('shipments.write') &&
          !activeOrg.isDemo && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald hover:bg-emerald-hover"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Create Shipment
            </button>
          )
        }
      />

      <div className="border border-hairline bg-graphite rounded-lg p-3.5 mb-6 text-xs text-muted">
        Logistics MVP status: manual status updates by dispatchers and carriers. No simulated GPS telemetry. Estimated delivery windows appear only when manually entered with their source.
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadFlow} />
      ) : (
        <div className="space-y-6">
          {showCreate && (
            <form onSubmit={handleCreateShipment} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-ivory">New Manual Shipment Dispatch</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Purchase Order</label>
                  <select
                    required
                    value={form.purchaseOrderId}
                    onChange={(e) => setForm((f) => ({ ...f, purchaseOrderId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  >
                    <option value="">Select PO...</option>
                    {orders.map((o) => (
                      <option key={String(o.id)} value={String(o.id)}>
                        {String(o.po_number)} — {String(o.status)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Carrier / Logistics Partner</label>
                  <input
                    required
                    value={form.carrierName}
                    onChange={(e) => setForm((f) => ({ ...f, carrierName: e.target.value }))}
                    placeholder="e.g. Athi Fleet Logistics"
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  value={form.driverName}
                  onChange={(e) => setForm((f) => ({ ...f, driverName: e.target.value }))}
                  placeholder="Driver name"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
                <input
                  value={form.driverPhone}
                  onChange={(e) => setForm((f) => ({ ...f, driverPhone: e.target.value }))}
                  placeholder="Driver +254 phone"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
                <input
                  value={form.vehiclePlate}
                  onChange={(e) => setForm((f) => ({ ...f, vehiclePlate: e.target.value }))}
                  placeholder="Vehicle plate (e.g. KDK 123A)"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  required
                  value={form.pickupLocation}
                  onChange={(e) => setForm((f) => ({ ...f, pickupLocation: e.target.value }))}
                  placeholder="Pickup warehouse / depot"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
                <input
                  required
                  value={form.deliveryAddress}
                  onChange={(e) => setForm((f) => ({ ...f, deliveryAddress: e.target.value }))}
                  placeholder="Destination branch / delivery address"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  value={form.estimatedWindow}
                  onChange={(e) => setForm((f) => ({ ...f, estimatedWindow: e.target.value }))}
                  placeholder="Manual ETA window (optional, e.g. Today 14:00-17:00 EAT)"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
                <input
                  value={form.estimatedWindowSource}
                  onChange={(e) => setForm((f) => ({ ...f, estimatedWindowSource: e.target.value }))}
                  placeholder="Window source (e.g. Dispatcher phone confirmation)"
                  className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                  Create Shipment
                </button>
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-xs rounded-md border border-hairline bg-surface text-muted">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {shipments.length === 0 ? (
            <EmptyState
              title="No shipments tracked yet"
              description="Create a shipment against a purchase order to track dispatch, transit events, and Proof of Delivery."
            />
          ) : (
            <div className="space-y-4">
              {shipments.map((s) => {
                const shpId = String(s.id);
                const events = s.events as Array<{
                  id: string;
                  status: string;
                  location_note: string;
                  notes: string;
                  reason_code: string | null;
                  actor_name: string;
                  created_at: string;
                }>;
                const pod = s.proofOfDelivery as { recipient_name: string; signature_text: string; captured_at: string } | null;
                const evDraft = eventForms[shpId] ?? {
                  status: 'In Transit' as (typeof SHIPMENT_STATUSES)[number],
                  locationNote: '',
                  notes: '',
                  reasonCode: 'RECIPIENT_UNAVAILABLE',
                  recipientName: '',
                  signatureText: '',
                };

                return (
                  <div key={shpId} className="border border-hairline bg-graphite rounded-lg p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-mono text-muted">
                          {String(s.shipment_number)} · PO {String(s.po_number)} · {String(s.carrier_name)}
                        </p>
                        <h3 className="text-sm font-semibold text-ivory mt-1">
                          {String(s.pickup_location)} → {String(s.delivery_address)}
                        </h3>
                        {Boolean(s.estimated_window) && (
                          <p className="text-xs text-muted mt-0.5">
                            Estimated window: <span className="text-ivory">{String(s.estimated_window)}</span> (Source: {String(s.estimated_window_source)})
                          </p>
                        )}
                      </div>
                      <StatusLabel status={String(s.status)} />
                    </div>

                    {/* Append-only timeline */}
                    <div className="border-t border-hairline pt-3 space-y-2">
                      <p className="text-xs font-semibold text-ivory">Delivery Events Timeline (Append-only)</p>
                      {events.map((ev) => (
                        <div key={ev.id} className="text-xs flex flex-wrap justify-between gap-2 text-muted">
                          <span>
                            <strong className="text-ivory">{ev.status}</strong> — {ev.notes}
                            {ev.location_note ? ` (${ev.location_note})` : ''}
                            {ev.reason_code ? ` [${ev.reason_code}]` : ''}
                          </span>
                          <span className="font-mono">{ev.created_at.slice(0, 16).replace('T', ' ')} · {ev.actor_name}</span>
                        </div>
                      ))}
                      {pod && (
                        <div className="mt-2 p-2.5 rounded-md bg-emerald/10 border border-emerald/30 text-xs text-ivory">
                          Proof of Delivery captured: Recipient <strong>{pod.recipient_name}</strong>
                          {pod.signature_text ? ` · Ref: ${pod.signature_text}` : ''} · {pod.captured_at.slice(0, 16).replace('T', ' ')}
                        </div>
                      )}
                    </div>

                    {activePermissions.has('shipments.update_status') && Number(s.is_demo) === 0 && (
                      <div className="border-t border-hairline pt-3 grid sm:grid-cols-5 gap-2 items-end">
                        <div>
                          <label className="block text-[11px] text-muted mb-1">Next Status</label>
                          <select
                            value={evDraft.status}
                            onChange={(e) =>
                              setEventForms((prev) => ({
                                ...prev,
                                [shpId]: { ...evDraft, status: e.target.value as (typeof SHIPMENT_STATUSES)[number] },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-hairline text-ivory"
                          >
                            {SHIPMENT_STATUSES.map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                        </div>
                        <input
                          value={evDraft.locationNote}
                          onChange={(e) => setEventForms((p) => ({ ...p, [shpId]: { ...evDraft, locationNote: e.target.value } }))}
                          placeholder="Checkpoint / town"
                          className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-hairline text-ivory"
                        />
                        <input
                          value={evDraft.notes}
                          onChange={(e) => setEventForms((p) => ({ ...p, [shpId]: { ...evDraft, notes: e.target.value } }))}
                          placeholder="Event notes"
                          className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-hairline text-ivory"
                        />
                        {evDraft.status === 'Delivered' ? (
                          <input
                            value={evDraft.recipientName}
                            onChange={(e) => setEventForms((p) => ({ ...p, [shpId]: { ...evDraft, recipientName: e.target.value } }))}
                            placeholder="POD Recipient Name"
                            className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-hairline text-ivory"
                          />
                        ) : evDraft.status === 'Failed' ? (
                          <input
                            value={evDraft.reasonCode}
                            onChange={(e) => setEventForms((p) => ({ ...p, [shpId]: { ...evDraft, reasonCode: e.target.value } }))}
                            placeholder="Failure code"
                            className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-hairline text-ivory"
                          />
                        ) : (
                          <div />
                        )}
                        <button
                          type="button"
                          onClick={() => handleAddEvent(shpId)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald text-on-emerald"
                        >
                          Record Event
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
