import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  CreditCard,
  Fingerprint,
  Lock,
  Moon,
  Shield,
  ShoppingBag,
  Sun,
  Truck,
} from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { ORG_TYPES } from '../../shared/schemas.ts';
import { StatusLabel } from '../../design/primitives.tsx';
import { LogisticsWatermark } from '../../design/LogisticsWatermark.tsx';
import { DataDustLayer } from '../../design/DataDustLayer.tsx';
import { CommercePhotoShowcase } from './CommercePhotoShowcase.tsx';
import mombasaPortImg from '../../assets/images/mombasa_port_cranes_1795780970714.jpg';
import tradeHubImg from '../../assets/images/nairobi_trade_hub_1795780969197.jpg';
import fleetDispatchImg from '../../assets/images/fleet_pickup_dispatch_1795780969778.jpg';

interface IntegrationRow {
  provider_key: string;
  display_name: string;
  category: string;
  state: string;
  config_summary: string;
}

const LAYER_CARDS = [
  {
    num: '01 · MTAANEX ID',
    title: 'Verified Business Identity & RBAC',
    desc: 'Multi-organisation memberships, Owner/Manager/Staff roles, fine-grained Staff permission tuning, private verification document review, and automatic re-verification on edits.',
    icon: Fingerprint,
    spanClass: 'md:col-span-1',
    accent: 'cobalt' as const,
  },
  {
    num: '02 · MTAANEX Trade',
    title: 'Directory, RFQs & Purchase Orders',
    desc: 'Published supplier catalogues with MOQs and bulk pricing tiers, multi-supplier RFQs, side-by-side quotation comparison, frozen PO snapshots, and a strict 11-state order machine.',
    icon: ShoppingBag,
    spanClass: 'md:col-span-2',
    accent: 'accent' as const,
  },
  {
    num: '03 · MTAANEX Ops',
    title: 'Branch Stock Ledger & Transfers',
    desc: 'Immutable stock movements (receipt, issue, adjustment, transfer, count), weighted average cost valuation, negative stock blocking, and two-step branch transfers.',
    icon: Boxes,
    spanClass: 'md:col-span-1',
    accent: 'cobalt' as const,
  },
  {
    num: '04 · MTAANEX Flow',
    title: 'Manual Dispatch & Proof of Delivery',
    desc: 'Delivery requests, carrier assignment, dispatcher-entered delivery windows labelled with source, append-only status events, failure codes, and POD capture.',
    icon: Truck,
    spanClass: 'md:col-span-1',
    accent: 'cobalt' as const,
  },
  {
    num: '05 · MTAANEX Pay',
    title: 'Invoicing, Sandbox M-Pesa & Reconciliation',
    desc: 'Integer-minor-unit invoices, Daraja Sandbox adapter with token-verified callbacks, manual payment references, refunds, and audited reconciliation.',
    icon: CreditCard,
    spanClass: 'md:col-span-1',
    accent: 'accent' as const,
  },
  {
    num: 'Cross-Cutting · MTAANEX Insight',
    title: 'Real-Record Operational Intelligence',
    desc: 'Procurement volume, completion rates, inventory turnover, stock-outs, and invoice ageing computed strictly from non-demo database records. Forecasting remains disabled until 6+ months of observed history exist.',
    icon: BarChart3,
    spanClass: 'md:col-span-3',
    accent: 'accent' as const,
  },
];

export function MtaanexBrandMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
      <rect x="2" y="2" width="24" height="24" rx="5" className="stroke-hairline-strong fill-surface" strokeWidth="1.5" />
      <path d="M7 19V9L14 14L21 9V19" className="stroke-accent" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="14" cy="20" r="2" className="fill-cobalt" />
    </svg>
  );
}

export function PublicSite({
  onEnterAuth,
  onOpenApp,
}: {
  onEnterAuth: (mode: 'login' | 'register') => void;
  onOpenApp: () => void;
}) {
  const { user, theme, setTheme } = useAuth();
  const [integrations, setIntegrations] = useState<IntegrationRow[]>([]);
  const [legalDoc, setLegalDoc] = useState<'privacy' | 'terms' | null>(null);

  const [leadForm, setLeadForm] = useState({
    fullName: '',
    businessName: '',
    email: '',
    phone: '',
    orgType: 'Retailer/Buyer' as (typeof ORG_TYPES)[number],
    monthlyVolumeNote: '',
    website: '', // honeypot
  });
  const [leadStatus, setLeadStatus] = useState<{
    submitting: boolean;
    error: string | null;
    leadId: string | null;
  }>({ submitting: false, error: null, leadId: null });

  useEffect(() => {
    apiRequest<{ integrations: IntegrationRow[] }>('/api/public/integrations-status', { orgId: null })
      .then((res) => setIntegrations(res.integrations))
      .catch(() => setIntegrations([]));
  }, []);

  async function handleLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLeadStatus({ submitting: true, error: null, leadId: null });
    try {
      const res = await apiRequest<{ ok: boolean; leadId: string }>('/api/public/demo-leads', {
        method: 'POST',
        orgId: null,
        body: leadForm,
      });
      setLeadStatus({ submitting: false, error: null, leadId: res.leadId });
      setLeadForm({
        fullName: '',
        businessName: '',
        email: '',
        phone: '',
        orgType: 'Retailer/Buyer',
        monthlyVolumeNote: '',
        website: '',
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to submit request.';
      setLeadStatus({ submitting: false, error: msg, leadId: null });
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-obsidian text-ivory flex flex-col relative">
        <LogisticsWatermark variant="website" className="fixed inset-0 z-0" />
        <DataDustLayer theme={theme} className="fixed inset-0 z-[1]" />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-accent focus:text-on-accent focus:rounded-md focus:text-sm focus:font-medium"
        >
          Skip to main content
        </a>

        {/* Strict 3-zone Top Bar Contract */}
        <header className="border-b border-hairline bg-obsidian/95 backdrop-blur-xs sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ivory whitespace-nowrap shrink-0"
            >
              <MtaanexBrandMark />
              <span>MTAANEX</span>
            </a>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm text-muted">
              <a href="#problem" className="hover:text-ivory transition-colors whitespace-nowrap shrink-0">
                Architecture
              </a>
              <a href="#layers" className="hover:text-ivory transition-colors whitespace-nowrap shrink-0">
                Layers
              </a>
              <a href="#trust" className="hover:text-ivory transition-colors whitespace-nowrap shrink-0">
                Trust
              </a>
              <a href="#demo" className="hover:text-ivory transition-colors whitespace-nowrap shrink-0">
                Request Demo
              </a>
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              {user ? (
                <button
                  type="button"
                  onClick={onOpenApp}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-accent text-on-accent hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0"
                >
                  Open Workspace
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onEnterAuth('login')}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-accent text-on-accent hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 relative z-10">
          {/* Hero Section with Interactive 3D Infrastructure Showcase */}
          <section id="top" className="relative overflow-hidden border-b border-hairline">
            <div className="absolute inset-0 bg-arch-grid opacity-25 pointer-events-none" aria-hidden="true" />
            <div
              className="absolute -top-40 right-0 w-[520px] h-[520px] rounded-full bg-accent/10 blur-3xl pointer-events-none"
              aria-hidden="true"
            />
            <div
              className="absolute -bottom-32 -left-24 w-[420px] h-[420px] rounded-full bg-cobalt/10 blur-3xl pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 sm:pt-16 sm:pb-20">
              <div className="grid lg:grid-cols-12 gap-10 items-center">
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                  className="lg:col-span-5"
                >
                  <p className="text-xs font-mono text-accent tracking-wide uppercase mb-3">
                    Kenya first · KES · Africa/Nairobi
                  </p>
                  <h1 className="font-display text-[clamp(2.2rem,4vw,3.4rem)] font-extrabold tracking-tight text-ivory leading-[1.06]">
                    The infrastructure layer for African commerce.
                  </h1>
                  <p className="text-base text-muted mt-5 leading-relaxed max-w-lg">
                    Connect. Operate. Trade. Move. Grow. MTAANEX links retailers, wholesalers, suppliers,
                    distributors, and logistics providers through verified procurement, immutable branch
                    stock ledgers, manual dispatch, and reconciled invoicing.
                  </p>

                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => (user ? onOpenApp() : onEnterAuth('register'))}
                      className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-md bg-accent text-on-accent hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>{user ? 'Go to Workspace' : 'Create Business Account'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <a
                      href="#demo"
                      className="inline-flex items-center px-5 py-3 text-sm font-medium rounded-md border border-hairline-strong bg-graphite text-ivory hover:bg-surface transition-colors whitespace-nowrap shrink-0"
                    >
                      Request Walkthrough
                    </a>
                    <button
                      type="button"
                      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-medium rounded-md border border-hairline bg-graphite text-muted hover:text-ivory transition-colors whitespace-nowrap shrink-0"
                    >
                      {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                      <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
                    </button>
                  </div>

                  <dl className="mt-8 pt-6 border-t border-hairline grid grid-cols-3 gap-4 text-xs">
                    <div>
                      <dt className="font-mono text-muted">Precision</dt>
                      <dd className="font-semibold text-ivory mt-1">Integer minor-unit KES</dd>
                    </div>
                    <div>
                      <dt className="font-mono text-muted">Isolation</dt>
                      <dd className="font-semibold text-ivory mt-1">Org-scoped tenancy</dd>
                    </div>
                    <div>
                      <dt className="font-mono text-muted">Settlement</dt>
                      <dd className="font-semibold text-ivory mt-1">Non-custodial rail</dd>
                    </div>
                  </dl>
                </motion.div>

                {/* Classy Interactive Real-Photography Showcase with 3D Perspective */}
                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.08, ease: 'easeOut' }}
                  className="lg:col-span-7"
                >
                  <CommercePhotoShowcase />
                </motion.div>
              </div>
            </div>
          </section>

          {/* Problem & Solution */}
          <section id="problem" className="bg-graphite/60 py-16">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.4 }}
              className="max-w-6xl mx-auto px-4 sm:px-6 grid md:grid-cols-2 gap-6"
            >
              <div className="border border-hairline bg-graphite rounded-lg p-6">
                <p className="text-xs font-mono text-cobalt mb-2">FRAGMENTED WORKFLOWS</p>
                <h2 className="font-display text-2xl font-bold text-ivory">
                  The coordination gap in regional trade
                </h2>
                <p className="text-sm text-muted mt-3 leading-relaxed">
                  Independent retailers, wholesalers, distributors, and transporters still coordinate orders
                  through disconnected chat messages, spreadsheets, paper delivery notes, and unlinked
                  mobile-money screenshots. Stock counts drift, invoices go unreconciled, and counterparties
                  lack verifiable commercial identity.
                </p>
              </div>
              <div className="border border-hairline bg-graphite rounded-lg p-6">
                <p className="text-xs font-mono text-accent mb-2">VERIFIABLE RAIL</p>
                <h2 className="font-display text-2xl font-bold text-ivory">
                  One audited multi-tenant operational rail
                </h2>
                <p className="text-sm text-muted mt-3 leading-relaxed">
                  MTAANEX unifies identity, RFQ-to-PO procurement, branch stock movements, manual shipment
                  tracking, and invoice reconciliation into a single platform—with strict tenant
                  isolation, immutable audit logs, and integer minor-unit financial precision.
                </p>
              </div>
            </motion.div>

            {/* Real-World Commercial Corridor Gallery */}
            <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-10 grid md:grid-cols-3 gap-5">
              {[
                {
                  img: mombasaPortImg,
                  kicker: 'Coastal & Inland Ports',
                  title: 'Port-to-Distributor Handover',
                  caption: 'Coordinate customs-cleared consignments into supplier catalogues and branch purchase orders.',
                  alt: 'East African maritime port terminal with gantry cranes and cargo ship at dusk',
                },
                {
                  img: tradeHubImg,
                  kicker: 'Branch Warehouses',
                  title: 'Verified Stock & Receiving',
                  caption: 'Record goods received against POs with immutable branch ledgers and weighted cost tracking.',
                  alt: 'Modern wholesale distribution warehouse with stacked pallets and operations team',
                },
                {
                  img: fleetDispatchImg,
                  kicker: 'Trucks & Regional Pickups',
                  title: 'Freight & Last-Mile POD',
                  caption: 'Schedule heavy trucks and commercial pickups with manual dispatch windows and Proof of Delivery.',
                  alt: 'Heavy freight trucks and commercial pickups docked at a Nairobi logistics loading bay',
                },
              ].map((card) => (
                <figure
                  key={card.title}
                  className="group border border-hairline bg-graphite rounded-lg overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-surface">
                    <img
                      src={card.img}
                      alt={card.alt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                    <div
                      className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none"
                      aria-hidden="true"
                    />
                    <span className="absolute bottom-3 left-3.5 font-mono text-[11px] text-[#F2A93B]">
                      {card.kicker}
                    </span>
                  </div>
                  <figcaption className="p-4">
                    <h3 className="font-display text-base font-semibold text-ivory">{card.title}</h3>
                    <p className="text-xs text-muted mt-1 leading-relaxed">{card.caption}</p>
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>

          {/* Five Layers + Cross-cutting Insight (Asymmetric Bento Grid) */}
          <section id="layers" className="border-t border-hairline py-16">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <div className="max-w-2xl mb-10">
                <p className="text-xs font-mono text-accent mb-2">SYSTEM ARCHITECTURE</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-ivory">
                  Five infrastructure layers, governed by Insight
                </h2>
                <p className="text-sm text-muted mt-2">
                  Every workflow connects end-to-end across organisations without exposing private supplier pricing or internal stock costs.
                </p>
              </div>

              <div className="grid md:grid-cols-3 gap-4">
                {LAYER_CARDS.map((layer, index) => {
                  const Icon = layer.icon;
                  const isAccent = layer.accent === 'accent';
                  return (
                    <motion.div
                      key={layer.num}
                      initial={{ opacity: 0, y: 14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.15 }}
                      transition={{ duration: 0.35, delay: Math.min(index * 0.05, 0.25) }}
                      className={`${layer.spanClass} group border border-hairline bg-graphite rounded-lg p-5 hover:border-accent/60 transition-colors flex flex-col justify-between`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-3 mb-3">
                          <span
                            className={`text-xs font-mono font-medium ${
                              isAccent ? 'text-accent' : 'text-cobalt'
                            }`}
                          >
                            {layer.num}
                          </span>
                          <span className="p-2 rounded-md border border-hairline bg-surface text-ivory group-hover:border-accent/40 transition-colors">
                            <Icon className="w-4 h-4" aria-hidden="true" />
                          </span>
                        </div>
                        <h3 className="font-display text-lg font-semibold text-ivory">{layer.title}</h3>
                        <p className="text-sm text-muted mt-2 leading-relaxed">{layer.desc}</p>
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Who it serves */}
              <div className="mt-8 border border-hairline bg-graphite rounded-lg p-6">
                <h3 className="font-display text-lg font-semibold text-ivory mb-4">
                  Built for every participant in the supply chain
                </h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
                  <div>
                    <p className="font-semibold text-ivory">Retailers &amp; Buyers</p>
                    <p className="text-muted mt-1">Compare quotes, track branch stock thresholds, receive POs partially, and reconcile supplier invoices.</p>
                  </div>
                  <div>
                    <p className="font-semibold text-ivory">Suppliers &amp; Wholesalers</p>
                    <p className="text-muted mt-1">Publish catalogues with bulk tiers, respond to RFQs privately, confirm orders, and issue numbered invoices.</p>
                  </div>
                  <div>
                    <p className="font-semibold text-ivory">Logistics Providers</p>
                    <p className="text-muted mt-1">Log manual dispatch windows, record pickup and delivery events, and capture recipient Proof of Delivery.</p>
                  </div>
                  <div>
                    <p className="font-semibold text-ivory">Enterprises</p>
                    <p className="text-muted mt-1">Enforce fine-grained Staff permissions, multi-branch transfers, and complete audit logs across entities.</p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Security & Integration Honesty */}
          <section id="trust" className="border-t border-hairline bg-graphite/50 py-16">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <div className="grid lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-5">
                  <div className="inline-flex items-center gap-2 text-xs font-mono text-accent mb-2">
                    <Shield className="w-4 h-4" aria-hidden="true" />
                    <span>Truthfulness &amp; Compliance</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-ivory">
                    Honest integration status &amp; non-custodial boundaries
                  </h2>
                  <p className="text-sm text-muted mt-3 leading-relaxed">
                    MTAANEX is commercial workflow infrastructure—not a bank, deposit-taker, or licensed
                    payment provider. We never hold customer funds, never store payment PINs or card
                    credentials, and never present sandbox or demo data as live production activity.
                  </p>
                  <ul className="mt-5 space-y-2.5 text-sm text-muted">
                    <li className="flex items-start gap-2">
                      <Lock className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Server-enforced tenancy isolation on every organisation-owned query</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-positive shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Idempotency receipts on orders, invoices, payments, callbacks, and refunds</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-positive shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Subscriptions track entitlements without charging until a billing provider is configured</span>
                    </li>
                  </ul>
                </div>

                <div className="lg:col-span-7 border border-hairline bg-graphite rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ivory">Current Integration States</h3>
                    <span className="text-xs font-mono text-muted">Live server registry</span>
                  </div>
                  <div className="divide-y divide-hairline">
                    {integrations.length === 0 ? (
                      <p className="p-5 text-sm text-muted">Loading integration registry...</p>
                    ) : (
                      integrations.map((intRow) => (
                        <div key={intRow.provider_key} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-ivory">{intRow.display_name}</p>
                            <p className="text-xs text-muted mt-0.5">{intRow.category} · {intRow.config_summary}</p>
                          </div>
                          <StatusLabel status={intRow.state} />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Demo & Contact Form */}
          <section id="demo" className="border-t border-hairline py-16">
            <div className="max-w-3xl mx-auto px-4 sm:px-6">
              <p className="text-xs font-mono text-accent mb-2">ONBOARDING</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-ivory">
                Request a commercial walkthrough
              </h2>
              <p className="text-sm text-muted mt-2">
                Submit your business details to schedule a live onboarding session for Kenya or East Africa operations.
              </p>

              <form onSubmit={handleLeadSubmit} className="mt-6 border border-hairline bg-graphite rounded-lg p-6 space-y-4">
                {leadStatus.error && (
                  <div role="alert" className="p-3 rounded-md border border-danger/40 bg-danger/10 text-sm text-ivory">
                    {leadStatus.error}
                  </div>
                )}
                {leadStatus.leadId && (
                  <div role="status" className="p-3 rounded-md border border-positive/40 bg-positive/10 text-sm text-ivory">
                    Demonstration request recorded (<span className="font-mono">{leadStatus.leadId}</span>). Thank you.
                  </div>
                )}

                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  value={leadForm.website}
                  onChange={(e) => setLeadForm((f) => ({ ...f, website: e.target.value }))}
                  className="hidden"
                />

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="lead-name" className="block text-xs font-medium text-muted mb-1.5">
                      Full name
                    </label>
                    <input
                      id="lead-name"
                      type="text"
                      required
                      value={leadForm.fullName}
                      onChange={(e) => setLeadForm((f) => ({ ...f, fullName: e.target.value }))}
                      placeholder="Wanjiku Kamau"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                    />
                  </div>
                  <div>
                    <label htmlFor="lead-biz" className="block text-xs font-medium text-muted mb-1.5">
                      Business name
                    </label>
                    <input
                      id="lead-biz"
                      type="text"
                      required
                      value={leadForm.businessName}
                      onChange={(e) => setLeadForm((f) => ({ ...f, businessName: e.target.value }))}
                      placeholder="Athi River Wholesale Ltd"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="lead-email" className="block text-xs font-medium text-muted mb-1.5">
                      Work email
                    </label>
                    <input
                      id="lead-email"
                      type="email"
                      required
                      value={leadForm.email}
                      onChange={(e) => setLeadForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="ops@company.co.ke"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                    />
                  </div>
                  <div>
                    <label htmlFor="lead-phone" className="block text-xs font-medium text-muted mb-1.5">
                      Phone (+254)
                    </label>
                    <input
                      id="lead-phone"
                      type="tel"
                      required
                      value={leadForm.phone}
                      onChange={(e) => setLeadForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="+254712345678"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="lead-type" className="block text-xs font-medium text-muted mb-1.5">
                      Organisation type
                    </label>
                    <select
                      id="lead-type"
                      value={leadForm.orgType}
                      onChange={(e) => setLeadForm((f) => ({ ...f, orgType: e.target.value as (typeof ORG_TYPES)[number] }))}
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                    >
                      {ORG_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="lead-note" className="block text-xs font-medium text-muted mb-1.5">
                      Monthly procurement / dispatch notes
                    </label>
                    <input
                      id="lead-note"
                      type="text"
                      value={leadForm.monthlyVolumeNote}
                      onChange={(e) => setLeadForm((f) => ({ ...f, monthlyVolumeNote: e.target.value }))}
                      placeholder="e.g. 3 branches in Nairobi & Kiambu"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={leadStatus.submitting}
                  className="px-5 py-2.5 text-sm font-semibold rounded-md bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-60 transition-colors"
                >
                  {leadStatus.submitting ? 'Submitting...' : 'Submit Demo Request'}
                </button>
              </form>
            </div>
          </section>
        </main>

        {/* Quiet Footer */}
        <footer className="relative z-10 border-t border-hairline bg-graphite/80 py-8">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-muted">
            <div className="flex flex-wrap items-center gap-2">
              <MtaanexBrandMark className="w-5 h-5" />
              <span className="font-display font-semibold text-ivory">MTAANEX</span>
              <span>·</span>
              <span>The infrastructure layer for African commerce</span>
              <span>·</span>
              <span>Nairobi, Kenya</span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={() => setLegalDoc('privacy')}
                className="hover:text-ivory underline underline-offset-4"
              >
                Privacy Policy (Draft — Pending Legal Review)
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('terms')}
                className="hover:text-ivory underline underline-offset-4"
              >
                Terms of Service (Draft — Pending Legal Review)
              </button>
            </div>
          </div>
        </footer>

        {legalDoc && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={legalDoc === 'privacy' ? 'Draft Privacy Policy' : 'Draft Terms of Service'}
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          >
            <div className="bg-graphite border border-hairline-strong rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6">
              <div className="flex items-start justify-between gap-4 border-b border-hairline pb-3 mb-4">
                <div>
                  <p className="text-xs font-mono text-warning">DRAFT — PENDING LEGAL REVIEW</p>
                  <h2 className="font-display text-xl font-semibold text-ivory mt-1">
                    {legalDoc === 'privacy'
                      ? 'MTAANEX Privacy Notice (Kenya Data Protection Act, 2019)'
                      : 'MTAANEX Commercial Terms of Service'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setLegalDoc(null)}
                  className="px-3 py-1.5 text-xs rounded-md border border-hairline bg-surface text-ivory"
                >
                  Close
                </button>
              </div>
              {legalDoc === 'privacy' ? (
                <div className="space-y-3 text-sm text-muted leading-relaxed">
                  <p>
                    This draft outlines MTAANEX obligations under the Kenya Data Protection Act, 2019 (Cap. 411C)
                    and the Office of the Data Protection Commissioner (ODPC) regulations. It must be reviewed
                    by Kenyan legal counsel prior to commercial launch.
                  </p>
                  <p>
                    <strong className="text-ivory">Data Collected:</strong> Business registration records, authorised
                    representative names, work emails, +254 phone numbers, procurement orders, stock movements,
                    and invoice/payment reference metadata. MTAANEX never collects or stores mobile money PINs or card numbers.
                  </p>
                  <p>
                    <strong className="text-ivory">Data Subject Rights:</strong> Users may request access, correction,
                    or deletion of personal data subject to statutory tax and commercial record-retention duties.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 text-sm text-muted leading-relaxed">
                  <p>
                    This draft outlines commercial platform terms and must be reviewed by legal counsel prior to paid billing activation.
                  </p>
                  <p>
                    <strong className="text-ivory">Non-Custodial Status:</strong> MTAANEX is a commercial workflow
                    software platform, not a licensed bank, payment service provider, or deposit-taker under Kenyan law.
                    Settlement occurs directly between trading parties or via authorised payment providers.
                  </p>
                  <p>
                    <strong className="text-ivory">Subscriptions:</strong> No subscription fees are charged until a billing
                    provider and executed commercial terms are active.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
