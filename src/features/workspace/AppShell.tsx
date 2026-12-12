import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Boxes,
  Building2,
  Command,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Truck,
  WifiOff,
  X,
} from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { t } from '../../shared/i18n.ts';
import { ORG_TYPES } from '../../shared/schemas.ts';
import { StatusLabel } from '../../design/primitives.tsx';
import { MtaanexBrandMark } from '../public/PublicSite.tsx';
import { LogisticsWatermark } from '../../design/LogisticsWatermark.tsx';

export type WorkspaceSection =
  | 'overview'
  | 'trade'
  | 'ops'
  | 'flow'
  | 'pay'
  | 'insight'
  | 'settings'
  | 'admin';

interface NotificationRow {
  id: string;
  title: string;
  body: string;
  is_read: number;
  created_at: string;
  link_path: string;
}

export function AppShell({
  activeSection,
  onSelectSection,
  onBackToPublic,
  children,
}: {
  activeSection: WorkspaceSection;
  onSelectSection: (s: WorkspaceSection) => void;
  onBackToPublic: () => void;
  children: React.ReactNode;
}) {
  const {
    user,
    organisations,
    demoOrganisations,
    activeOrg,
    platformAdminClaimed,
    isOnline,
    theme,
    locale,
    toasts,
    setTheme,
    setLocale,
    dismissToast,
    selectOrganisation,
    refreshSession,
    logout,
    pushToast,
  } = useAuth();

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [showCreateOrgModal, setShowCreateOrgModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  // Create Organisation Form state
  const [orgForm, setOrgForm] = useState({
    name: '',
    orgType: 'Retailer/Buyer' as (typeof ORG_TYPES)[number],
    businessCategory: 'Retail & Supermarkets',
    countryCode: 'KE' as 'KE' | 'UG' | 'TZ' | 'RW',
    currency: 'KES' as 'KES' | 'UGX' | 'TZS' | 'RWF',
    contactEmail: user?.email ?? '',
    contactPhone: user?.phone || '+254712345678',
    registrationNumber: '',
    taxPin: '',
    region: 'Nairobi',
    isBuyer: true,
    isSupplier: false,
  });
  const [creatingOrg, setCreatingOrg] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
      }
      if (e.key === 'Escape') {
        setShowCommandPalette(false);
        setShowNotifications(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    if (!user) return;
    apiRequest<{ notifications: NotificationRow[] }>('/api/notifications', {
      orgId: activeOrg?.id ?? null,
    })
      .then((r) => setNotifications(r.notifications))
      .catch(() => {});
  }, [user, activeOrg?.id, activeSection]);

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setCreatingOrg(true);
    try {
      const res = await apiRequest<{ organisation: { id: string; name: string } }>('/api/organisations', {
        method: 'POST',
        orgId: null,
        body: orgForm,
      });
      await refreshSession();
      selectOrganisation(res.organisation.id);
      setShowCreateOrgModal(false);
      pushToast({
        tone: 'success',
        title: 'Organisation created',
        detail: `${res.organisation.name} is active and awaiting verification.`,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not create organisation',
        detail: err instanceof ApiClientError ? err.message : 'Validation failed.',
      });
    } finally {
      setCreatingOrg(false);
    }
  }

  const navItems: Array<{ id: WorkspaceSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: t('nav.overview', locale), icon: LayoutDashboard },
    { id: 'trade', label: t('nav.trade', locale), icon: ShoppingBag },
    { id: 'ops', label: t('nav.ops', locale), icon: Boxes },
    { id: 'flow', label: t('nav.flow', locale), icon: Truck },
    { id: 'pay', label: t('nav.pay', locale), icon: CreditCard },
    { id: 'insight', label: t('nav.insight', locale), icon: BarChart3 },
    { id: 'settings', label: t('nav.settings', locale), icon: Settings },
  ];

  const showAdminLink =
    user?.platformRole === 'admin' || user?.platformRole === 'support' || !platformAdminClaimed;

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const commandActions = [
    ...navItems.map((n) => ({ label: `Go to ${n.label}`, action: () => onSelectSection(n.id) })),
    ...(showAdminLink ? [{ label: 'Go to Platform Admin Console', action: () => onSelectSection('admin') }] : []),
    { label: 'Register New Organisation', action: () => setShowCreateOrgModal(true) },
    { label: `Switch theme to ${theme === 'dark' ? 'Light' : 'Dark'}`, action: () => setTheme(theme === 'dark' ? 'light' : 'dark') },
    { label: 'View Public Website', action: onBackToPublic },
  ].filter((a) => a.label.toLowerCase().includes(commandQuery.toLowerCase()));

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-obsidian text-ivory flex">
      {/* Desktop Left Rail */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden md:flex flex-col border-r border-hairline bg-graphite shrink-0 transition-all duration-200 ${
          railCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="h-14 px-4 border-b border-hairline flex items-center justify-between">
          {!railCollapsed && (
            <button
              type="button"
              onClick={onBackToPublic}
              className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-ivory whitespace-nowrap"
            >
              <MtaanexBrandMark className="w-5 h-5" />
              <span>MTAANEX</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setRailCollapsed((c) => !c)}
            aria-label={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-md text-muted hover:text-ivory hover:bg-surface"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald text-on-emerald'
                    : 'text-muted hover:text-ivory hover:bg-surface'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!railCollapsed && <span>{item.label}</span>}
              </button>
            );
          })}

          {showAdminLink && (
            <div className="pt-3 mt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => onSelectSection('admin')}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  activeSection === 'admin'
                    ? 'bg-emerald text-on-emerald'
                    : 'text-muted hover:text-ivory hover:bg-surface'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!railCollapsed && <span>{t('nav.admin', locale)}</span>}
              </button>
            </div>
          )}
        </nav>

        {!railCollapsed && (
          <div className="p-3 border-t border-hairline text-xs text-muted">
            <p className="truncate text-ivory font-medium">{user?.fullName}</p>
            <p className="truncate font-mono text-[11px]">{user?.email}</p>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0 relative">
        <LogisticsWatermark variant="workspace" className="fixed inset-0 md:left-60 z-0" />
        {/* Top Bar */}
        <header className="h-14 border-b border-hairline bg-graphite px-3 sm:px-5 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
            <label htmlFor="org-switcher" className="sr-only">
              Active Organisation
            </label>
            <select
              id="org-switcher"
              value={activeOrg?.id ?? ''}
              onChange={(e) => selectOrganisation(e.target.value)}
              className="bg-surface border border-hairline rounded-md px-2.5 py-1.5 text-xs sm:text-sm text-ivory max-w-[200px] sm:max-w-[260px] truncate"
            >
              {organisations.length > 0 && (
                <optgroup label="Your Organisations">
                  {organisations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.verificationStatus})
                    </option>
                  ))}
                </optgroup>
              )}
              {demoOrganisations.length > 0 && (
                <optgroup label="Demo Sandbox (Isolated)">
                  {demoOrganisations.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            {activeOrg && (
              <div className="hidden lg:flex items-center gap-2">
                <StatusLabel status={activeOrg.verificationStatus} />
                {activeOrg.isDemo && (
                  <span className="text-[11px] font-mono font-semibold text-warning border border-warning/40 bg-warning/10 px-2 py-0.5 rounded-md">
                    DEMO
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowCreateOrgModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-hairline bg-surface text-ivory hover:border-hairline-strong whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">New Org</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowCommandPalette(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-md border border-hairline bg-surface text-muted hover:text-ivory"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Search</span>
              <kbd className="font-mono text-[10px] border border-hairline px-1 rounded-xs inline-flex items-center gap-0.5">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setLocale(locale === 'en-KE' ? 'sw-KE' : 'en-KE')}
              className="px-2 py-1.5 text-[11px] font-mono rounded-md border border-hairline bg-surface text-muted hover:text-ivory"
              aria-label="Switch language locale"
            >
              {locale}
            </button>

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="p-2 rounded-md border border-hairline bg-surface text-muted hover:text-ivory"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications((v) => !v)}
                aria-label="Notifications"
                className="p-2 rounded-md border border-hairline bg-surface text-muted hover:text-ivory relative"
              >
                <Bell className="w-3.5 h-3.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 rounded-full bg-emerald text-on-emerald text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 bg-graphite border border-hairline-strong rounded-lg shadow-lg z-40 p-3">
                  <div className="flex items-center justify-between pb-2 border-b border-hairline mb-2">
                    <span className="text-xs font-semibold text-ivory">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setShowNotifications(false)}
                      className="text-xs text-muted hover:text-ivory"
                    >
                      Close
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-muted py-4 text-center">No notifications yet.</p>
                  ) : (
                    <ul className="space-y-2 max-h-72 overflow-y-auto">
                      {notifications.map((n) => (
                        <li
                          key={n.id}
                          className="p-2 rounded-md bg-surface border border-hairline text-xs"
                        >
                          <p className="font-medium text-ivory">{n.title}</p>
                          <p className="text-muted mt-0.5">{n.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-hairline bg-surface text-muted hover:text-ivory"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* System truth banners */}
        {!isOnline && (
          <div role="status" className="bg-danger/15 border-b border-danger/40 px-4 py-2 text-xs text-ivory flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
            <span>{t('common.offlineWarning', locale)}</span>
          </div>
        )}
        {activeOrg?.isDemo && (
          <div role="status" className="bg-warning/10 border-b border-warning/30 px-4 py-2 text-xs text-ivory flex items-center justify-between gap-2">
            <span>{t('common.demoBanner', locale)}</span>
            <button
              type="button"
              onClick={() => setShowCreateOrgModal(true)}
              className="underline font-semibold text-emerald whitespace-nowrap shrink-0"
            >
              Create Real Organisation
            </button>
          </div>
        )}

        {/* Main Workspace Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto relative z-10">
          {!activeOrg ? (
            <div className="border border-hairline bg-graphite rounded-lg p-8 max-w-xl mx-auto mt-10 text-center">
              <h2 className="font-display text-xl font-semibold text-ivory">Create your first business organisation</h2>
              <p className="text-sm text-muted mt-2">
                Register your company to start creating branches, inviting team members, publishing catalogues, or submitting RFQs.
              </p>
            <button
              type="button"
              onClick={() => setShowCreateOrgModal(true)}
              className="mt-5 px-5 py-2.5 text-sm font-semibold rounded-md bg-accent text-on-accent hover:bg-accent-hover transition-colors"
            >
              Create Organisation
            </button>
            </div>
          ) : (
            <motion.div
              key={`${activeSection}-${activeOrg.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {children}
            </motion.div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (<= 768px) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-graphite border-t border-hairline grid grid-cols-6 h-14"
      >
        {[
          { id: 'overview' as const, label: 'Home', icon: LayoutDashboard },
          { id: 'trade' as const, label: 'Trade', icon: ShoppingBag },
          { id: 'ops' as const, label: 'Ops', icon: Boxes },
          { id: 'flow' as const, label: 'Flow', icon: Truck },
          { id: 'pay' as const, label: 'Pay', icon: CreditCard },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                onSelectSection(tab.id);
              }}
              className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] ${
                active ? 'text-emerald font-semibold' : 'text-muted'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMoreOpen((v) => !v)}
          className="flex flex-col items-center justify-center min-h-[44px] text-[11px] text-muted"
        >
          <Menu className="w-4 h-4 mb-0.5" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {mobileMoreOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-obsidian/95 p-5 flex flex-col">
          <div className="flex items-center justify-between border-b border-hairline pb-3 mb-4">
            <span className="font-display font-semibold text-ivory">More Workspace Modules</span>
            <button
              type="button"
              onClick={() => setMobileMoreOpen(false)}
              className="p-2 text-muted hover:text-ivory min-h-[44px] min-w-[44px]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                onSelectSection('insight');
                setMobileMoreOpen(false);
              }}
              className="w-full text-left px-4 py-3 rounded-md bg-graphite border border-hairline text-sm text-ivory min-h-[44px]"
            >
              Insight Analytics
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectSection('settings');
                setMobileMoreOpen(false);
              }}
              className="w-full text-left px-4 py-3 rounded-md bg-graphite border border-hairline text-sm text-ivory min-h-[44px]"
            >
              Settings, Team &amp; MTAANEX ID
            </button>
            {showAdminLink && (
              <button
                type="button"
                onClick={() => {
                  onSelectSection('admin');
                  setMobileMoreOpen(false);
                }}
                className="w-full text-left px-4 py-3 rounded-md bg-graphite border border-hairline text-sm text-ivory min-h-[44px]"
              >
                Platform Admin Console
              </button>
            )}
          </div>
        </div>
      )}

      {/* Command Palette Modal */}
      {showCommandPalette && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-20 p-4"
          onClick={() => setShowCommandPalette(false)}
        >
          <div
            className="bg-graphite border border-hairline-strong rounded-lg max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3 border-b border-hairline flex items-center gap-2">
              <Search className="w-4 h-4 text-muted" aria-hidden="true" />
              <input
                type="text"
                autoFocus
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="Jump to module or action..."
                className="w-full bg-transparent text-sm text-ivory focus:outline-none"
              />
            </div>
            <ul className="max-h-72 overflow-y-auto divide-y divide-hairline">
              {commandActions.map((act) => (
                <li key={act.label}>
                  <button
                    type="button"
                    onClick={() => {
                      act.action();
                      setShowCommandPalette(false);
                      setCommandQuery('');
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-ivory hover:bg-surface"
                  >
                    {act.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Create Organisation Modal */}
      {showCreateOrgModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create business organisation"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="bg-graphite border border-hairline-strong rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-hairline pb-3 mb-4">
              <h2 className="font-display text-lg font-semibold text-ivory">Register Business Organisation</h2>
              <button
                type="button"
                onClick={() => setShowCreateOrgModal(false)}
                className="text-xs px-2.5 py-1.5 rounded-md border border-hairline bg-surface text-ivory"
              >
                Cancel
              </button>
            </div>
            <form onSubmit={handleCreateOrg} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Business Legal Name</label>
                  <input
                    required
                    value={orgForm.name}
                    onChange={(e) => setOrgForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Kariobangi Distributors Ltd"
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Organisation Type</label>
                  <select
                    value={orgForm.orgType}
                    onChange={(e) => setOrgForm((f) => ({ ...f, orgType: e.target.value as (typeof ORG_TYPES)[number] }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  >
                    {ORG_TYPES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Country</label>
                  <select
                    value={orgForm.countryCode}
                    onChange={(e) => {
                      const code = e.target.value as 'KE' | 'UG' | 'TZ' | 'RW';
                      const curMap = { KE: 'KES', UG: 'UGX', TZ: 'TZS', RW: 'RWF' } as const;
                      setOrgForm((f) => ({ ...f, countryCode: code, currency: curMap[code] }));
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  >
                    <option value="KE">Kenya (KES)</option>
                    <option value="UG">Uganda (UGX)</option>
                    <option value="TZ">Tanzania (TZS)</option>
                    <option value="RW">Rwanda (RWF)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Region / County</label>
                  <input
                    required
                    value={orgForm.region}
                    onChange={(e) => setOrgForm((f) => ({ ...f, region: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Category</label>
                  <input
                    required
                    value={orgForm.businessCategory}
                    onChange={(e) => setOrgForm((f) => ({ ...f, businessCategory: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Contact Email</label>
                  <input
                    type="email"
                    required
                    value={orgForm.contactEmail}
                    onChange={(e) => setOrgForm((f) => ({ ...f, contactEmail: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Contact Phone</label>
                  <input
                    required
                    value={orgForm.contactPhone}
                    onChange={(e) => setOrgForm((f) => ({ ...f, contactPhone: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted mb-1">Business Reg No. (CR12 / BRS)</label>
                  <input
                    required
                    value={orgForm.registrationNumber}
                    onChange={(e) => setOrgForm((f) => ({ ...f, registrationNumber: e.target.value }))}
                    placeholder="PVT-2026-00123"
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Tax PIN (e.g. KRA PIN)</label>
                  <input
                    value={orgForm.taxPin}
                    onChange={(e) => setOrgForm((f) => ({ ...f, taxPin: e.target.value }))}
                    placeholder="P051..."
                    className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                  />
                </div>
              </div>

              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-sm text-ivory">
                  <input
                    type="checkbox"
                    checked={orgForm.isBuyer}
                    onChange={(e) => setOrgForm((f) => ({ ...f, isBuyer: e.target.checked }))}
                  />
                  <span>Operates as Buyer</span>
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-ivory">
                  <input
                    type="checkbox"
                    checked={orgForm.isSupplier}
                    onChange={(e) => setOrgForm((f) => ({ ...f, isSupplier: e.target.checked }))}
                  />
                  <span>Operates as Supplier</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={creatingOrg}
                className="w-full py-2.5 text-sm font-semibold rounded-md bg-emerald text-on-emerald hover:bg-emerald-hover disabled:opacity-60"
              >
                {creatingOrg ? 'Creating...' : 'Create Organisation & Default Branch'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Live Region Toasts */}
      <div aria-live="polite" className="fixed bottom-16 md:bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none">
        {toasts.map((tst) => (
          <div
            key={tst.id}
            className={`pointer-events-auto p-3.5 rounded-md border bg-graphite shadow-lg flex items-start justify-between gap-3 ${
              tst.tone === 'error'
                ? 'border-danger/60'
                : tst.tone === 'success'
                ? 'border-emerald/50'
                : 'border-hairline-strong'
            }`}
          >
            <div>
              <p className="text-xs font-semibold text-ivory">{tst.title}</p>
              {tst.detail && <p className="text-xs text-muted mt-0.5">{tst.detail}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(tst.id)}
              className="text-xs text-muted hover:text-ivory"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
    </MotionConfig>
  );
}
