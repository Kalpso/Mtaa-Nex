import React, { useEffect, useState } from 'react';
import { apiRequest, ApiClientError, downloadPrivateFile } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { formatMoney } from '../../shared/money.ts';
import {
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';

export function AdminView() {
  const { user, platformAdminClaimed, refreshSession, pushToast } = useAuth();
  const [passcode, setPasscode] = useState('');
  const [claiming, setClaiming] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);
  const [overview, setOverview] = useState<Record<string, number> | null>(null);
  const [orgs, setOrgs] = useState<Array<Record<string, unknown>>>([]);
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [disputes, setDisputes] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [leads, setLeads] = useState<Array<Record<string, unknown>>>([]);

  const [decisionReason, setDecisionReason] = useState<Record<string, string>>({});

  const isPlatformStaff = user?.platformRole === 'admin' || user?.platformRole === 'support';

  async function loadAdmin() {
    if (!isPlatformStaff) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, orgRes, usrRes, dspRes, audRes, leadRes] = await Promise.all([
        apiRequest<{ platformStats: Record<string, number> }>('/api/admin/overview', { orgId: null }),
        apiRequest<{ organisations: Array<Record<string, unknown>> }>('/api/admin/organisations', { orgId: null }),
        apiRequest<{ users: Array<Record<string, unknown>> }>('/api/admin/users', { orgId: null }),
        apiRequest<{ disputes: Array<Record<string, unknown>> }>('/api/admin/disputes', { orgId: null }),
        apiRequest<{ auditLogs: Array<Record<string, unknown>> }>('/api/admin/audit-logs?limit=50', { orgId: null }),
        apiRequest<{ leads: Array<Record<string, unknown>> }>('/api/admin/leads', { orgId: null }),
      ]);
      setOverview(ov.platformStats);
      setOrgs(orgRes.organisations);
      setUsers(usrRes.users);
      setDisputes(dspRes.disputes);
      setAuditLogs(audRes.auditLogs);
      setLeads(leadRes.leads);
    } catch (err) {
      setError(err instanceof ApiClientError ? { message: err.message, referenceId: err.referenceId } : { message: 'Failed to load admin console.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAdmin();
  }, [isPlatformStaff]);

  async function handleClaimAdmin(e: React.FormEvent) {
    e.preventDefault();
    setClaiming(true);
    try {
      await apiRequest('/api/auth/claim-platform-admin', {
        method: 'POST',
        orgId: null,
        body: { passcode: passcode || undefined },
      });
      await refreshSession();
      pushToast({ tone: 'success', title: 'Platform Administrator role activated' });
    } catch (err) {
      pushToast({ tone: 'error', title: 'Claim failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    } finally {
      setClaiming(false);
    }
  }

  async function handleVerificationDecision(
    orgId: string,
    status: 'Approved' | 'Rejected' | 'Suspended' | 'Resubmission Required'
  ) {
    try {
      await apiRequest(`/api/admin/verifications/${orgId}/decide`, {
        method: 'POST',
        orgId: null,
        body: { status, reason: decisionReason[orgId] || '' },
      });
      pushToast({ tone: 'success', title: `Organisation marked ${status}` });
      await loadAdmin();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Decision rejected', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleResolveDispute(disputeId: string) {
    try {
      await apiRequest(`/api/admin/disputes/${disputeId}/resolve`, {
        method: 'POST',
        orgId: null,
        body: {
          resolution: 'Mutual Settlement',
          reason: decisionReason[disputeId] || 'Reviewed by platform administrator',
        },
      });
      pushToast({ tone: 'success', title: 'Dispute resolved' });
      await loadAdmin();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  if (!isPlatformStaff) {
    return (
      <div>
        <PageHeader
          breadcrumbs={['MTAANEX', 'Platform Admin']}
          title="Platform Administration Bootstrap"
          subtitle="Platform permissions are separated from organisation roles. Claim first-run platform administrator access if unconfigured."
        />
        <form onSubmit={handleClaimAdmin} className="border border-hairline bg-graphite rounded-lg p-6 max-w-md space-y-4">
          <p className="text-xs text-muted">
            {platformAdminClaimed
              ? 'A platform administrator already exists. Enter the configured ADMIN_BOOTSTRAP_PASSCODE to elevate this account.'
              : 'No platform administrator has been claimed yet. You can claim one-time initial administrator rights for this signed-in account.'}
          </p>
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Passcode (only if ADMIN_BOOTSTRAP_PASSCODE is set)"
            className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
          />
          <button
            type="submit"
            disabled={claiming}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald"
          >
            {claiming ? 'Claiming...' : 'Claim Platform Administrator'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', 'Platform Admin']}
        title="Platform Administration Console"
        subtitle="Real-record analytics (demo data strictly excluded), business verification queue, disputes, and immutable audit logs."
      />

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadAdmin} />
      ) : (
        <div className="space-y-6">
          {overview && (
            <div className="grid grid-cols-2 lg:grid-cols-4 border border-hairline bg-graphite rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-hairline">
              <div className="p-4">
                <p className="text-xs text-muted">Real Organisations</p>
                <p className="font-display text-xl font-semibold tabular-nums text-ivory mt-1">{overview.totalRealOrganisations}</p>
                <p className="text-xs text-warning mt-0.5">{overview.pendingVerifications} pending verification</p>
              </div>
              <div className="p-4">
                <p className="text-xs text-muted">Real Trade Volume</p>
                <p className="font-display text-xl font-semibold tabular-nums text-ivory mt-1">
                  {formatMoney(overview.realTradeVolumeMinor ?? 0, 'KES')}
                </p>
                <p className="text-xs text-muted mt-0.5">{overview.totalRealOrders} real POs</p>
              </div>
              <div className="p-4">
                <p className="text-xs text-muted">Confirmed Payments (Non-Demo)</p>
                <p className="font-display text-xl font-semibold tabular-nums text-ivory mt-1">
                  {formatMoney(overview.confirmedPaymentsMinor ?? 0, 'KES')}
                </p>
                <p className="text-xs text-muted mt-0.5">{overview.confirmedPaymentsCount} payment(s)</p>
              </div>
              <div className="p-4">
                <p className="text-xs text-muted">Governance Queue</p>
                <p className="font-display text-xl font-semibold tabular-nums text-ivory mt-1">
                  {overview.openDisputes} disputes · {overview.openTickets} tickets
                </p>
                <p className="text-xs text-muted mt-0.5">{overview.totalRealUsers} real users</p>
              </div>
            </div>
          )}

          {/* Business Verification Queue */}
          <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-hairline">
              <h2 className="text-sm font-semibold text-ivory">Business Verification &amp; Organisation Directory</h2>
            </div>
            <div className="divide-y divide-hairline">
              {orgs.map((o) => {
                const orgId = String(o.id);
                const docs = (o.documents ?? []) as Array<{ id: string; document_type: string; file_name: string }>;
                return (
                  <div key={orgId} className="p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-ivory">{String(o.name)}</p>
                        <p className="text-muted">
                          {String(o.org_type)} · Reg {String(o.registration_number)} · {String(o.region)} · Plan {String(o.plan_code ?? 'STARTER')}
                        </p>
                      </div>
                      <StatusLabel status={String(o.verification_status)} />
                    </div>

                    {docs.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {docs.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => downloadPrivateFile(`/api/verification/documents/${d.id}/download`, d.file_name)}
                            className="px-2.5 py-1 rounded-sm border border-hairline bg-surface text-ivory"
                          >
                            View {d.document_type}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Mandatory audit reason (min 5 chars)"
                        value={decisionReason[orgId] ?? ''}
                        onChange={(e) => setDecisionReason((prev) => ({ ...prev, [orgId]: e.target.value }))}
                        className="px-2.5 py-1.5 rounded-md bg-surface border border-hairline text-ivory min-w-[240px]"
                      />
                      <button type="button" onClick={() => handleVerificationDecision(orgId, 'Approved')} className="px-3 py-1.5 rounded-md bg-emerald text-on-emerald font-semibold">
                        Approve
                      </button>
                      <button type="button" onClick={() => handleVerificationDecision(orgId, 'Resubmission Required')} className="px-3 py-1.5 rounded-md border border-warning/40 bg-warning/10 text-warning">
                        Request Resubmission
                      </button>
                      <button type="button" onClick={() => handleVerificationDecision(orgId, 'Rejected')} className="px-3 py-1.5 rounded-md border border-danger/40 bg-danger/10 text-danger">
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Disputes */}
          {disputes.length > 0 && (
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline">
                <h2 className="text-sm font-semibold text-ivory">Disputes Queue</h2>
              </div>
              <div className="divide-y divide-hairline">
                {disputes.map((d) => (
                  <div key={String(d.id)} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-ivory">{String(d.organisation_name)} · {String(d.entity_type)} ({String(d.entity_id)})</p>
                      <p className="text-muted">{String(d.reason)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusLabel status={String(d.status)} />
                      {String(d.status) !== 'Resolved' && (
                        <button type="button" onClick={() => handleResolveDispute(String(d.id))} className="px-3 py-1.5 rounded-md bg-emerald text-on-emerald font-semibold">
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Demo Requests / Leads */}
          {leads.length > 0 && (
            <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-hairline">
                <h2 className="text-sm font-semibold text-ivory">Public Demo Requests ({leads.length})</h2>
              </div>
              <div className="divide-y divide-hairline">
                {leads.map((l) => (
                  <div key={String(l.id)} className="p-3.5 flex justify-between text-xs">
                    <div>
                      <p className="font-semibold text-ivory">{String(l.business_name)} — {String(l.full_name)}</p>
                      <p className="text-muted">{String(l.email)} · {String(l.phone)} · {String(l.org_type)}</p>
                    </div>
                    <span className="font-mono text-muted">{String(l.created_at).slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Immutable Audit Log */}
          <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-hairline">
              <h2 className="text-sm font-semibold text-ivory">Immutable Audit Log ({auditLogs.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-hairline text-muted">
                    <th className="py-2 px-4">Timestamp</th>
                    <th className="py-2 px-4">Actor</th>
                    <th className="py-2 px-4">Action</th>
                    <th className="py-2 px-4">Summary &amp; Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {auditLogs.map((a) => (
                    <tr key={String(a.id)}>
                      <td className="py-2 px-4 font-mono text-muted">{String(a.created_at).slice(0, 19).replace('T', ' ')}</td>
                      <td className="py-2 px-4 text-ivory">{String(a.actor_email ?? 'system')}</td>
                      <td className="py-2 px-4 font-mono text-emerald">{String(a.action)}</td>
                      <td className="py-2 px-4 text-muted">
                        <span className="text-ivory">{String(a.change_summary)}</span>
                        {Boolean(a.reason) && <span> · Reason: {String(a.reason)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Users summary */}
          <section className="border border-hairline bg-graphite rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-hairline">
              <h2 className="text-sm font-semibold text-ivory">Registered Users ({users.length})</h2>
            </div>
            <div className="divide-y divide-hairline">
              {users.map((u) => (
                <div key={String(u.id)} className="px-4 py-2.5 flex justify-between text-xs">
                  <span className="text-ivory">{String(u.full_name)} ({String(u.email)})</span>
                  <span className="font-mono text-muted">platform={String(u.platform_role)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
