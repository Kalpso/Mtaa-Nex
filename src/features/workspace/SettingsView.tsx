import React, { useEffect, useState } from 'react';
import { apiRequest, ApiClientError, downloadPrivateFile } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { ORG_PERMISSIONS, type OrgPermission } from '../../shared/permissions.ts';
import { formatMoney } from '../../shared/money.ts';
import type { PlanCode } from '../../shared/subscriptions.ts';
import {
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusLabel,
} from '../../design/primitives.tsx';

type SettingsTab = 'profile' | 'branches' | 'team' | 'verification' | 'billing' | 'integrations' | 'support';

export function SettingsView() {
  const { activeOrg, activePermissions, refreshSession, pushToast } = useAuth();
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; referenceId?: string } | null>(null);

  const [orgData, setOrgData] = useState<Record<string, unknown> | null>(null);
  const [branches, setBranches] = useState<Array<Record<string, unknown>>>([]);
  const [members, setMembers] = useState<Array<Record<string, unknown>>>([]);
  const [invitations, setInvitations] = useState<Array<Record<string, unknown>>>([]);
  const [documents, setDocuments] = useState<Array<Record<string, unknown>>>([]);
  const [billing, setBilling] = useState<Record<string, unknown> | null>(null);
  const [integrations, setIntegrations] = useState<Array<Record<string, unknown>>>([]);
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);

  const [profileForm, setProfileForm] = useState({
    name: '',
    region: '',
    contactEmail: '',
    contactPhone: '',
    registrationNumber: '',
    taxPin: '',
    isBuyer: true,
    isSupplier: false,
    allowNegativeStock: false,
  });

  const [branchForm, setBranchForm] = useState({ name: '', code: '', region: '', address: '', phone: '' });
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'staff' as 'staff' | 'manager', expiresInHours: 72 });
  const [lastInviteToken, setLastInviteToken] = useState<string | null>(null);
  const [docType, setDocType] = useState<'CR12 / Incorporation Certificate' | 'KRA PIN Certificate' | 'Business Permit' | 'Director ID'>('CR12 / Incorporation Certificate');
  const [ticketForm, setTicketForm] = useState({ subject: '', category: 'Verification', description: '' });

  async function loadSettings() {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const cur = await apiRequest<{
        organisation: Record<string, unknown>;
        branches: Array<Record<string, unknown>>;
        members: Array<Record<string, unknown>>;
        documents: Array<Record<string, unknown>>;
      }>('/api/organisations/current');

      setOrgData(cur.organisation);
      setBranches(cur.branches);
      setMembers(cur.members);
      setDocuments(cur.documents);

      setProfileForm({
        name: String(cur.organisation.name),
        region: String(cur.organisation.region),
        contactEmail: String(cur.organisation.contact_email),
        contactPhone: String(cur.organisation.contact_phone),
        registrationNumber: String(cur.organisation.registration_number),
        taxPin: String(cur.organisation.tax_pin ?? ''),
        isBuyer: Number(cur.organisation.is_buyer) === 1,
        isSupplier: Number(cur.organisation.is_supplier) === 1,
        allowNegativeStock: Number(cur.organisation.allow_negative_stock) === 1,
      });

      const [intRes, tktRes] = await Promise.all([
        apiRequest<{ integrations: Array<Record<string, unknown>> }>('/api/integrations/status'),
        apiRequest<{ tickets: Array<Record<string, unknown>> }>('/api/support/tickets'),
      ]);
      setIntegrations(intRes.integrations);
      setTickets(tktRes.tickets);

      if (activePermissions.has('team.read')) {
        const invRes = await apiRequest<{ invitations: Array<Record<string, unknown>> }>('/api/organisations/invitations');
        setInvitations(invRes.invitations);
      }
      if (activePermissions.has('billing.read')) {
        const billRes = await apiRequest<Record<string, unknown>>('/api/subscriptions/current');
        setBilling(billRes);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? { message: err.message, referenceId: err.referenceId } : { message: 'Unable to load settings.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSettings();
  }, [activeOrg?.id]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ reverificationTriggered: boolean }>('/api/organisations/current', {
        method: 'PATCH',
        body: profileForm,
      });
      await refreshSession();
      pushToast({
        tone: res.reverificationTriggered ? 'info' : 'success',
        title: res.reverificationTriggered ? 'Saved — Re-verification triggered' : 'MTAANEX ID profile updated',
      });
      await loadSettings();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Update failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleCreateBranch(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/organisations/branches', { method: 'POST', body: branchForm });
      setBranchForm({ name: '', code: '', region: '', address: '', phone: '' });
      pushToast({ tone: 'success', title: 'Branch added' });
      await loadSettings();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Branch error', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ invitation: { inviteToken?: string } }>('/api/organisations/invitations', {
        method: 'POST',
        body: inviteForm,
      });
      setLastInviteToken(res.invitation.inviteToken ?? null);
      setInviteForm((f) => ({ ...f, email: '' }));
      pushToast({ tone: 'success', title: 'Single-use invitation created' });
      await loadSettings();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Invite failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleToggleMemberPerm(member: Record<string, unknown>, perm: OrgPermission) {
    try {
      const current = JSON.parse(String(member.custom_permissions_json || '{"grant":[],"revoke":[]}')) as {
        grant: OrgPermission[];
        revoke: OrgPermission[];
      };
      const hasGrant = current.grant.includes(perm);
      const nextGrant = hasGrant ? current.grant.filter((p) => p !== perm) : [...current.grant, perm];
      await apiRequest(`/api/organisations/members/${member.id}/permissions`, {
        method: 'PATCH',
        body: { grant: nextGrant, revoke: current.revoke },
      });
      pushToast({ tone: 'success', title: 'Member permissions updated' });
      await loadSettings();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Permission update failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest('/api/organisations/verification/documents', {
          method: 'POST',
          body: {
            documentType: docType,
            fileName: file.name,
            mimeType: file.type || 'application/pdf',
            base64Content: String(reader.result),
          },
        });
        pushToast({ tone: 'success', title: 'Private document uploaded for review' });
        await loadSettings();
      } catch (err) {
        pushToast({ tone: 'error', title: 'Upload rejected', detail: err instanceof ApiClientError ? err.message : 'Error' });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handlePlanSwitch(planCode: PlanCode) {
    try {
      await apiRequest('/api/subscriptions/change', {
        method: 'POST',
        idempotencyKey: `sub-${activeOrg!.id}-${planCode}-${Date.now()}`,
        body: { planCode, reason: `User selected ${planCode}` },
      });
      pushToast({ tone: 'success', title: `Switched plan to ${planCode} (no billing charge)` });
      await loadSettings();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Plan change failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/support/tickets', { method: 'POST', body: ticketForm });
      setTicketForm({ subject: '', category: 'Verification', description: '' });
      pushToast({ tone: 'success', title: 'Support ticket opened' });
      await loadSettings();
    } catch (err) {
      pushToast({ tone: 'error', title: 'Ticket failed', detail: err instanceof ApiClientError ? err.message : 'Error' });
    }
  }

  if (!activeOrg) return null;

  return (
    <div>
      <PageHeader
        breadcrumbs={['MTAANEX', activeOrg.name, 'Settings']}
        title="MTAANEX ID &amp; Organisation Settings"
        subtitle="Business identity, verification documents, branches, team RBAC permissions, subscriptions, and integration status."
      />

      <div className="flex flex-wrap gap-1 p-1 rounded-md bg-graphite border border-hairline mb-6 w-fit">
        {[
          { id: 'profile' as const, label: 'MTAANEX ID' },
          { id: 'branches' as const, label: `Branches (${branches.length})` },
          { id: 'team' as const, label: `Team (${members.length})` },
          { id: 'verification' as const, label: 'Verification' },
          { id: 'billing' as const, label: 'Subscription' },
          { id: 'integrations' as const, label: 'Integrations' },
          { id: 'support' as const, label: 'Support' },
        ].map((tItem) => (
          <button
            key={tItem.id}
            type="button"
            onClick={() => setTab(tItem.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap ${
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
        <ErrorState message={error.message} referenceId={error.referenceId} onRetry={loadSettings} />
      ) : (
        <>
          {tab === 'profile' && orgData && (
            <form onSubmit={handleSaveProfile} className="border border-hairline bg-graphite rounded-lg p-6 space-y-4 max-w-2xl">
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <div>
                  <p className="text-xs font-mono text-muted">ID: {String(orgData.id)}</p>
                  <h2 className="font-display text-lg font-semibold text-ivory">{String(orgData.name)}</h2>
                </div>
                <StatusLabel status={String(orgData.verification_status)} />
              </div>
              <p className="text-xs text-muted">
                Note: Editing verified registration fields (Legal Name, Registration Number, Tax PIN) on an Approved business triggers re-verification.
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Business Name</label>
                  <input
                    value={profileForm.name}
                    onChange={(e) => setProfileForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Region</label>
                  <input
                    value={profileForm.region}
                    onChange={(e) => setProfileForm((f) => ({ ...f, region: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Registration Number</label>
                  <input
                    value={profileForm.registrationNumber}
                    onChange={(e) => setProfileForm((f) => ({ ...f, registrationNumber: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Tax PIN</label>
                  <input
                    value={profileForm.taxPin}
                    onChange={(e) => setProfileForm((f) => ({ ...f, taxPin: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-5 pt-1 text-xs text-ivory">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={profileForm.isBuyer} onChange={(e) => setProfileForm((f) => ({ ...f, isBuyer: e.target.checked }))} />
                  Buyer capability
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={profileForm.isSupplier} onChange={(e) => setProfileForm((f) => ({ ...f, isSupplier: e.target.checked }))} />
                  Supplier capability
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={profileForm.allowNegativeStock} onChange={(e) => setProfileForm((f) => ({ ...f, allowNegativeStock: e.target.checked }))} />
                  Allow authorised negative stock adjustments
                </label>
              </div>
              {activePermissions.has('org.write') && !activeOrg.isDemo && (
                <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">
                  Save MTAANEX ID Profile
                </button>
              )}
            </form>
          )}

          {tab === 'branches' && (
            <div className="space-y-6">
              {activePermissions.has('branches.write') && !activeOrg.isDemo && (
                <form onSubmit={handleCreateBranch} className="border border-hairline bg-graphite rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-ivory">Add Branch Location</h3>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <input required value={branchForm.name} onChange={(e) => setBranchForm((f) => ({ ...f, name: e.target.value }))} placeholder="Branch name" className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory" />
                    <input required value={branchForm.code} onChange={(e) => setBranchForm((f) => ({ ...f, code: e.target.value }))} placeholder="Code (e.g. MSA-02)" className="px-3 py-2 text-sm font-mono rounded-md bg-surface border border-hairline text-ivory" />
                    <input required value={branchForm.region} onChange={(e) => setBranchForm((f) => ({ ...f, region: e.target.value }))} placeholder="Region / County" className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory" />
                    <input required value={branchForm.address} onChange={(e) => setBranchForm((f) => ({ ...f, address: e.target.value }))} placeholder="Street address" className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory" />
                  </div>
                  <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">Create Branch</button>
                </form>
              )}
              <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                {branches.map((b) => (
                  <div key={String(b.id)} className="p-4 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-ivory">{String(b.code)} · {String(b.name)}</p>
                      <p className="text-muted">{String(b.address)} ({String(b.region)})</p>
                    </div>
                    {Number(b.is_default) === 1 && <span className="font-mono text-emerald">Default</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'team' && (
            <div className="space-y-6">
              {activePermissions.has('team.invite') && !activeOrg.isDemo && (
                <form onSubmit={handleInvite} className="border border-hairline bg-graphite rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-ivory">Invite Team Member (Single-Use Expiring Link)</h3>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <input type="email" required value={inviteForm.email} onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))} placeholder="teammate@company.co.ke" className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory" />
                    <select value={inviteForm.role} onChange={(e) => setInviteForm((f) => ({ ...f, role: e.target.value as 'staff' | 'manager' }))} className="px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory">
                      <option value="staff">Staff (restricted defaults)</option>
                      <option value="manager">Manager</option>
                    </select>
                    <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">Send Invitation</button>
                  </div>
                  {lastInviteToken && (
                    <div className="p-3 rounded-md bg-surface border border-emerald/40 text-xs">
                      <p className="text-ivory font-medium">SMTP Pending Configuration — copy single-use invite token for recipient:</p>
                      <p className="font-mono text-emerald mt-1 select-all break-all">{lastInviteToken}</p>
                    </div>
                  )}
                </form>
              )}

              <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                {members.map((m) => {
                  const custom = JSON.parse(String(m.custom_permissions_json || '{"grant":[],"revoke":[]}')) as { grant: OrgPermission[] };
                  return (
                    <div key={String(m.id)} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-ivory">{String(m.full_name)} ({String(m.email)})</p>
                          <p className="text-muted">Role: <span className="font-mono text-ivory">{String(m.role)}</span></p>
                        </div>
                        <StatusLabel status={String(m.status)} />
                      </div>
                      {activePermissions.has('team.manage') && String(m.role) === 'staff' && (
                        <div className="pt-2 border-t border-hairline flex flex-wrap gap-1.5">
                          <span className="text-muted mr-1">Owner Staff Grants:</span>
                          {(['products.write', 'orders.submit', 'orders.accept', 'stock.adjust', 'invoices.issue', 'payments.reconcile'] as OrgPermission[]).map((perm) => {
                            const active = custom.grant.includes(perm);
                            return (
                              <button
                                key={perm}
                                type="button"
                                onClick={() => handleToggleMemberPerm(m, perm)}
                                className={`px-2 py-1 rounded-sm border font-mono text-[11px] ${
                                  active ? 'border-emerald bg-emerald/15 text-emerald' : 'border-hairline bg-surface text-muted'
                                }`}
                              >
                                {active ? '✓ ' : '+ '}
                                {perm}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {invitations.length > 0 && (
                <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                  <div className="px-4 py-2.5 text-xs font-semibold text-ivory">Invitation History</div>
                  {invitations.map((inv) => (
                    <div key={String(inv.id)} className="px-4 py-2.5 flex justify-between text-xs text-muted">
                      <span>{String(inv.email)} · {String(inv.role)}</span>
                      <span className="font-mono">{inv.used_at ? 'Accepted' : `Expires ${String(inv.expires_at).slice(0, 10)}`}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'verification' && (
            <div className="space-y-6 max-w-2xl">
              <div className="border border-hairline bg-graphite rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-ivory">Private Verification Document Upload</h3>
                  <StatusLabel status={activeOrg.verificationStatus} />
                </div>
                <p className="text-xs text-muted">
                  Documents are stored in private server storage with strict access checks. No public URLs are created. Allowed: PDF, PNG, JPEG, WEBP (max 2MB).
                </p>
                {activePermissions.has('verification.submit') && !activeOrg.isDemo && (
                  <div className="grid sm:grid-cols-2 gap-3 pt-2">
                    <select value={docType} onChange={(e) => setDocType(e.target.value as typeof docType)} className="px-3 py-2 text-xs rounded-md bg-surface border border-hairline text-ivory">
                      <option value="CR12 / Incorporation Certificate">CR12 / Incorporation Certificate</option>
                      <option value="KRA PIN Certificate">KRA PIN Certificate</option>
                      <option value="Business Permit">County Business Permit</option>
                      <option value="Director ID">Director ID</option>
                    </select>
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={handleFileUpload} className="text-xs text-muted file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:bg-emerald file:text-on-emerald file:font-semibold" />
                  </div>
                )}
              </div>

              <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                {documents.length === 0 ? (
                  <p className="p-4 text-xs text-muted">No verification documents uploaded yet.</p>
                ) : (
                  documents.map((d) => (
                    <div key={String(d.id)} className="p-4 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-ivory">{String(d.document_type)}</p>
                        <p className="text-muted font-mono">{String(d.file_name)} · {Math.round(Number(d.size_bytes) / 1024)} KB</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadPrivateFile(`/api/verification/documents/${d.id}/download`, String(d.file_name))}
                        className="px-3 py-1.5 rounded-md border border-hairline bg-surface text-ivory"
                      >
                        Download Private File
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'billing' && billing && (
            <div className="space-y-6">
              <div className="border border-warning/40 bg-warning/10 rounded-lg p-3.5 text-xs text-ivory">
                {String(billing.billingNotice)}
              </div>
              <div className="grid md:grid-cols-4 gap-4">
                {(billing.plans as Array<{ code: PlanCode; name: string; tagline: string; priceMinor: number | null; currency: string; features: string[] }>).map((plan) => {
                  const cur = (billing.currentSubscription as { planCode: PlanCode }).planCode === plan.code;
                  return (
                    <div key={plan.code} className={`border rounded-lg p-4 flex flex-col justify-between bg-graphite ${cur ? 'border-emerald' : 'border-hairline'}`}>
                      <div>
                        <p className="text-xs font-mono text-emerald">{plan.code}</p>
                        <h3 className="font-display text-lg font-semibold text-ivory mt-1">{plan.name}</h3>
                        <p className="font-mono text-sm text-ivory mt-2">
                          {plan.priceMinor === null ? 'Custom pricing' : plan.priceMinor === 0 ? 'Free' : `${formatMoney(plan.priceMinor, plan.currency)} / month`}
                        </p>
                        <ul className="mt-3 space-y-1 text-xs text-muted">
                          {plan.features.map((f) => <li key={f}>• {f}</li>)}
                        </ul>
                      </div>
                      {activePermissions.has('billing.manage') && !activeOrg.isDemo && (
                        <button
                          type="button"
                          disabled={cur}
                          onClick={() => handlePlanSwitch(plan.code)}
                          className={`mt-4 w-full py-2 text-xs font-semibold rounded-md ${cur ? 'bg-surface text-muted' : 'bg-emerald text-on-emerald'}`}
                        >
                          {cur ? 'Active Plan' : 'Switch Entitlement'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'integrations' && (
            <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
              {integrations.map((i) => (
                <div key={String(i.provider_key)} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-ivory">{String(i.display_name)}</p>
                    <p className="text-muted mt-0.5">{String(i.category)} · {String(i.config_summary)}</p>
                  </div>
                  <StatusLabel status={String(i.state)} />
                </div>
              ))}
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-6 max-w-2xl">
              <form onSubmit={handleSubmitTicket} className="border border-hairline bg-graphite rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-semibold text-ivory">Open Support Ticket</h3>
                <input required value={ticketForm.subject} onChange={(e) => setTicketForm((f) => ({ ...f, subject: e.target.value }))} placeholder="Subject" className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory" />
                <textarea required rows={3} value={ticketForm.description} onChange={(e) => setTicketForm((f) => ({ ...f, description: e.target.value }))} placeholder="Describe the issue..." className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory" />
                <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald text-on-emerald">Submit Ticket</button>
              </form>
              <div className="border border-hairline bg-graphite rounded-lg divide-y divide-hairline">
                {tickets.map((tkt) => (
                  <div key={String(tkt.id)} className="p-4 flex justify-between text-xs">
                    <div>
                      <p className="font-semibold text-ivory">{String(tkt.subject)}</p>
                      <p className="text-muted">{String(tkt.description)}</p>
                    </div>
                    <StatusLabel status={String(tkt.status)} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
