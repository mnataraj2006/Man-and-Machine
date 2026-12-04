import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Fingerprint,
  HelpCircle,
  Lock,
  Mail,
  Menu,
  Minus,
  Receipt,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import saasBillingService from '../services/saasBillingService.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import BrandLogo from '../components/Brand/BrandLogo.jsx';

const FEATURE_LABELS = {
  MULTI_BRANCH: 'Multi-Branch Management',
  BIOMETRIC_INTEGRATION: 'Biometric ADMS & Access Control',
  ADVANCED_REPORTS: 'Advanced Analytics & Reports',
  FINANCIAL_ANALYTICS: 'Finance, Invoices & Expenses',
  WHATSAPP_NOTIFICATIONS: 'WhatsApp Business Alerts',
  EMAIL_NOTIFICATIONS: 'Automated Email Notifications',
  EMPLOYEE_MANAGEMENT: 'Employee & Staff Directory',
  TRAINER_MANAGEMENT: 'Trainer & Workout Coaching',
  DATA_EXPORTS: 'CSV, Excel & PDF Exports',
  CUSTOM_BRANDING: 'White-Label Gym Branding',
  API_ACCESS: 'Platform API & Bridge Access',
};

const PREVIEW_TABS = [
  {
    key: 'members',
    label: 'Member & Front Desk',
    title: 'Active Directory & Membership Validity',
    caption: 'Branch-scoped client directory with monotonic tenant IDs and instant trainer assignment.',
    columns: ['Member ID', 'Branch', 'Plan Status', 'Validity'],
    rows: [
      ['MM000142', 'Main Studio', 'ACTIVE', '30 days left'],
      ['MM000143', 'North Annex', 'EXPIRING', '3 days left'],
      ['MM000144', 'Main Studio', 'PAUSED', 'On hold'],
    ],
  },
  {
    key: 'biometric',
    label: 'Biometric ADMS',
    title: 'eSSL X2008 LAN Bridge & Attendance Sync',
    caption: 'Local Windows Bridge buffers offline punches in SQLite and verifies membership before syncing.',
    columns: ['Terminal SN', 'Role', 'Queue', 'State'],
    rows: [
      ['X2008-ENTRY-01', 'CHECK_IN', '0 queued', 'ONLINE'],
      ['X2008-EXIT-02', 'CHECK_OUT', '0 queued', 'ONLINE'],
      ['X2008-ANNEX-01', 'CHECK_IN', '2 buffered', 'SYNCING'],
    ],
  },
  {
    key: 'finance',
    label: 'GST Finance Ledger',
    title: 'Integer-Paise Invoicing & Idempotent Payments',
    caption: 'Immutable financial audit logs with outbox-backed receipt delivery and cash approval controls.',
    columns: ['Invoice #', 'Method', 'Amount', 'Ledger'],
    rows: [
      ['INV-2026-0812', 'UPI', '₹3,500', 'PAID'],
      ['INV-2026-0813', 'CASH', '₹6,000', 'PENDING APPROVAL'],
      ['INV-2026-0814', 'CARD', '₹2,499', 'PAID'],
    ],
  },
];

const FAQS = [
  {
    q: 'What happens if the gym loses internet on an eSSL X2008 biometric door?',
    a: 'The Windows ADMS Bridge installed on your reception PC stores incoming attendance punches in a local SQLite durable queue and replays them cleanly once connectivity resumes, with duplicate-event protection.',
  },
  {
    q: 'Are financial records and multi-branch gyms strictly isolated?',
    a: 'Yes. Every gym tenant operates with isolated tenant keys, branch-scoped permission checks, integer-paise monetary arithmetic, and immutable audit trails separating gym member payments from SaaS billing.',
  },
  {
    q: 'How are SaaS subscriptions billed and renewed?',
    a: 'All plans are priced transparently from live backend subscription schedules in INR with manual Razorpay checkout renewal and downloadable GST invoices—never hidden automatic charges.',
  },
  {
    q: 'Can staff access be limited by role and branch?',
    a: 'Yes. Role permissions separate Gym Owners, Gym Admins, Branch Managers, Receptionists, Accountants, Trainers, Employees, and Members, alongside optional per-tenant custom roles.',
  },
];

const formatLimit = (val, unit = '') => {
  if (val === undefined || val === null) return '—';
  if (Number(val) < 0) return 'Unlimited';
  return `${Number(val).toLocaleString('en-IN')}${unit ? ` ${unit}` : ''}`;
};

export default function LandingPage({ onNavigate }) {
  const [plans, setPlans] = useState([]);
  const [featureCatalog, setFeatureCatalog] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState('');
  const [interval, setInterval] = useState('MONTHLY');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [previewKey, setPreviewKey] = useState('members');

  const loadPlans = async () => {
    setLoadingPlans(true);
    setPlansError('');
    try {
      const res = await saasBillingService.getPublicPlans();
      setPlans(Array.isArray(res.plans) ? res.plans : []);
      setFeatureCatalog(Array.isArray(res.featureCatalog) ? res.featureCatalog : []);
    } catch (err) {
      setPlansError(err.message || 'Unable to load subscription plans.');
    } finally {
      setLoadingPlans(false);
    }
  };

  useEffect(() => {
    loadPlans();
  }, []);

  const go = (path) => {
    setMobileNavOpen(false);
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const scrollToSection = (id) => {
    setMobileNavOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const getPriceForInterval = (plan) => {
    const field =
      interval === 'ANNUAL'
        ? 'annual'
        : interval === 'HALF_YEARLY'
          ? 'halfYearly'
          : interval === 'QUARTERLY'
            ? 'quarterly'
            : 'monthly';
    const raw = Number(plan?.pricing?.[field] ?? 0);
    const discountPct = Math.min(100, Math.max(0, Number(plan?.pricing?.discounts?.[field] ?? 0)));
    const net = Math.max(0, Math.round(raw * (1 - discountPct / 100)));
    return { raw, discountPct, net };
  };

  const featureMap = new Map(featureCatalog.map((f) => [f.key, f]));

  const allFeatureKeys = Array.from(
    new Set(plans.flatMap((p) => (Array.isArray(p.enabledFeatures) ? p.enabledFeatures : [])))
  );

  const activePreview = PREVIEW_TABS.find((t) => t.key === previewKey) || PREVIEW_TABS[0];

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F7] selection:bg-[#D62E1F] selection:text-white">
      {/* ── HEADER ── */}
      <header className="sticky top-0 z-40 border-b border-[#202027] bg-[#09090B]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center"
          >
            <BrandLogo variant="horizontal" theme="auto" size="md" subtitle="Gym Operations SaaS" />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#C2C5CC]" aria-label="Primary">
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-white cursor-pointer transition-colors">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-white cursor-pointer transition-colors">
              Onboarding
            </button>
            <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-white cursor-pointer transition-colors">
              Pricing
            </button>
            <button type="button" onClick={() => scrollToSection('compare')} className="hover:text-white cursor-pointer transition-colors">
              Compare
            </button>
            <button type="button" onClick={() => scrollToSection('faq')} className="hover:text-white cursor-pointer transition-colors">
              FAQ
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <button
              type="button"
              onClick={() => go('/login')}
              className="rounded-lg border border-[#2A2A32] bg-[#16161A] px-4 py-2 text-xs font-semibold text-[#F5F5F7] hover:border-[#F24B3D] cursor-pointer transition-colors"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => go('/signup')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BD2417] cursor-pointer transition-colors"
            >
              <span>Get Started</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden flex h-11 w-11 items-center justify-center rounded-lg border border-[#2A2A32] bg-[#16161A] text-white cursor-pointer"
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-[#202027] bg-[#111114] px-4 py-4 space-y-3 text-sm font-medium">
            <div className="grid grid-cols-2 gap-2">
              {[
                ['features', 'Features'],
                ['how-it-works', 'Onboarding'],
                ['pricing', 'Pricing'],
                ['faq', 'FAQ'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => scrollToSection(id)}
                  className="rounded-lg bg-[#16161A] border border-[#2A2A32] py-2.5 text-[#F5F5F7] cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => go('/login')}
                className="flex-1 min-h-[44px] rounded-lg border border-[#2A2A32] bg-[#16161A] py-2.5 text-white font-semibold cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => go('/register')}
                className="flex-1 min-h-[44px] rounded-lg bg-[#D62E1F] py-2.5 text-white font-semibold cursor-pointer"
              >
                Start Your Gym
              </button>
            </div>
          </div>
        )}
      </header>

      {/* ── ARCHITECTURAL SPLIT HERO & WORKSPACE PREVIEW ── */}
      <section className="border-b border-[#202027]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <h1
              className="font-display text-4xl font-bold uppercase tracking-tight text-white sm:text-5xl lg:text-[3.4rem]"
              style={{ lineHeight: 1.04 }}
            >
              Precision Operations for Modern Gyms &amp; Multi-Branch Chains.
            </h1>
            <p className="text-base text-[#C2C5CC] leading-relaxed max-w-xl">
              {DEFAULT_SAAS_BRAND.appName} unites member memberships, branch-scoped permissions, GST-compliant invoicing,
              trainer coaching, and eSSL X2008 ADMS biometric door access inside one isolated workspace.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => go('/register')}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#D62E1F] px-6 py-3 text-sm font-semibold text-white hover:bg-[#BD2417] cursor-pointer transition-colors"
              >
                <span>Start Your Gym</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go('/login')}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#2A2A32] bg-[#16161A] px-6 py-3 text-sm font-semibold text-white hover:border-[#F24B3D] cursor-pointer transition-colors"
              >
                <Lock className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            </div>
            <div className="pt-4 border-t border-[#202027] grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="font-semibold text-[#F5F5F7]">Multi-Tenant Isolation</div>
                <div className="text-[#9CA0A8] mt-0.5">Branch &amp; role boundaries</div>
              </div>
              <div>
                <div className="font-semibold text-[#F5F5F7]">eSSL X2008 ADMS Bridge</div>
                <div className="text-[#9CA0A8] mt-0.5">Offline SQLite punch recovery</div>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <div className="font-semibold text-[#F5F5F7]">Integer-Paise Ledger</div>
                <div className="text-[#9CA0A8] mt-0.5">Idempotent receipts &amp; audit trail</div>
              </div>
            </div>
          </div>

          {/* Interactive Interface Demonstration */}
          <div className="lg:col-span-6">
            <div className="rounded-xl border border-[#2A2A32] bg-[#111114] overflow-hidden shadow-2xl">
              <div className="px-4 py-3 border-b border-[#202027] bg-[#16161A] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-[#9CA0A8]">
                  Product Interface Preview (Demo Sample)
                </span>
                <div className="flex items-center gap-1" role="tablist" aria-label="Workspace preview modules">
                  {PREVIEW_TABS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={previewKey === t.key}
                      onClick={() => setPreviewKey(t.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        previewKey === t.key
                          ? 'bg-[#D62E1F] text-white'
                          : 'text-[#C2C5CC] hover:bg-[#1E1E24]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[#F5F5F7]">{activePreview.title}</h2>
                  <p className="text-xs text-[#9CA0A8] mt-0.5">{activePreview.caption}</p>
                </div>

                <div className="overflow-x-auto border-t border-[#202027] pt-3">
                  <table className="mm-table">
                    <thead>
                      <tr>
                        {activePreview.columns.map((col) => (
                          <th key={col}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activePreview.rows.map((r, i) => (
                        <tr key={i}>
                          <td className="font-mono text-xs text-[#F5F5F7]">{r[0]}</td>
                          <td className="text-xs text-[#C2C5CC]">{r[1]}</td>
                          <td className="text-xs font-semibold text-[#F5F5F7] mm-tabular">{r[2]}</td>
                          <td className="text-xs text-[#9CA0A8] mm-tabular">{r[3]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── CORE OPERATIONAL PILLARS ── */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 space-y-12">
        <div className="max-w-2xl space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
            Built Around Daily Front-Desk, Finance &amp; Floor Operations
          </h2>
          <p className="text-sm text-[#C2C5CC]">
            Every operational screen separates front-desk speed from financial oversight and member self-service.
          </p>
        </div>

        <div className="divide-y divide-[#202027] border-y border-[#202027]">
          {[
            {
              icon: Users,
              domain: 'Membership & CRM',
              headline: 'Walk-in enrollment, plan pricing by branch & clear expiry state',
              detail:
                'Issue permanent tenant-scoped client IDs, switch or renew passes cleanly, pause active memberships without losing billing history, and empower members on mobile.',
              points: ['Branch-specific pricing overrides', 'Pause, resume & cancellation audit', 'Mobile Member Portal'],
            },
            {
              icon: Receipt,
              domain: 'Finance & GST Billing',
              headline: 'Integer-paise arithmetic, idempotent collection & cash approval queue',
              detail:
                'Prevent duplicate double-charging under intermittent network links, require manager approval for cash ledger adjustments, and reconcile daily/monthly totals accurately.',
              points: ['Printable itemized invoices', 'Outbox-queued payment alerts', 'Reconciliation & refund ledger'],
            },
            {
              icon: Fingerprint,
              domain: 'Biometric ADMS Control',
              headline: 'eSSL X2008 terminal sync powered by local Windows SQLite Bridge',
              detail:
                'Register multiple CHECK_IN and CHECK_OUT devices per branch. Local reception Windows Bridge queues scans offline during internet cuts and updates access cleanly on renewal.',
              points: ['Device-scoped biometric PIN mapping', 'Membership-gated eligibility checks', 'Live Bridge diagnostics'],
            },
            {
              icon: Building2,
              domain: 'Multi-Branch & Roles',
              headline: 'Separate portals for Owners, Staff, Trainers & Members',
              detail:
                'Enforce granular permissions across Branch Managers, Accountants, and Receptionists while scoping Trainers strictly to assigned athletes and workout schedules.',
              points: ['36 tenant permission gates', 'Tenant white-label configuration', 'TOTP MFA & recovery codes'],
            },
          ].map((row) => {
            const Icon = row.icon;
            return (
              <div key={row.domain} className="py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-4 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#D62E1F]/12 border border-[#F24B3D]/35 flex items-center justify-center text-[#F24B3D] shrink-0">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="text-base font-bold text-[#F5F5F7]">{row.domain}</div>
                </div>
                <div className="lg:col-span-5 space-y-1.5">
                  <h3 className="text-base font-semibold text-[#F5F5F7]">{row.headline}</h3>
                  <p className="text-sm text-[#9CA0A8] leading-relaxed">{row.detail}</p>
                </div>
                <ul className="lg:col-span-3 space-y-1.5 text-xs text-[#C2C5CC]">
                  {row.points.map((pt) => (
                    <li key={pt} className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── ONBOARDING SEQUENCE ── */}
      <section id="how-it-works" className="border-y border-[#202027] bg-[#111114]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 space-y-8">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
              From Registration to Live Floor Operations
            </h2>
          </div>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              [
                'Select Plan & Provision Workspace',
                'Pick an active tier from live subscription pricing, verify business & owner details, and activate via Razorpay checkout.',
              ],
              [
                'Configure Branches, Plans & Staff',
                'Follow the guided setup checklist to establish membership plans, tax defaults, trainers, receptionists, and permissions.',
              ],
              [
                'Connect Windows Bridge & Biometrics',
                'Download your Bridge credentials, pair local eSSL X2008 terminals over LAN, and enroll members with consent.',
              ],
            ].map(([title, desc], idx) => (
              <li key={title} className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-2">
                <div className="text-xs font-mono font-semibold text-[#F24B3D]">Phase {idx + 1}</div>
                <h3 className="text-base font-bold text-[#F5F5F7]">{title}</h3>
                <p className="text-sm text-[#9CA0A8] leading-relaxed">{desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── LIVE PRICING ── */}
      <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
              Transparent SaaS Subscription Plans
            </h2>
            <p className="text-sm text-[#9CA0A8]">
              Fetched live from platform billing configuration. Renew manually—no surprise recurring charges.
            </p>
          </div>
          <div className="inline-flex flex-wrap rounded-lg border border-[#2A2A32] bg-[#111114] p-1 text-xs self-start" role="group" aria-label="Billing interval">
            {[
              ['MONTHLY', 'Monthly'],
              ['QUARTERLY', 'Quarterly'],
              ['HALF_YEARLY', 'Half-Yearly'],
              ['ANNUAL', 'Annual'],
            ].map(([intv, label]) => (
              <button
                key={intv}
                type="button"
                onClick={() => setInterval(intv)}
                className={`rounded-md px-3.5 py-2 font-semibold uppercase cursor-pointer transition-colors ${
                  interval === intv ? 'bg-[#D62E1F] text-white' : 'text-[#C2C5CC] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loadingPlans && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-96 rounded-xl border border-[#202027] bg-[#16161A]" />
            ))}
          </div>
        )}

        {!loadingPlans && plansError && (
          <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-6 text-center space-y-3">
            <p className="text-sm text-red-200">{plansError}</p>
            <button
              type="button"
              onClick={loadPlans}
              className="rounded-lg bg-[#D62E1F] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Retry Loading Plans
            </button>
          </div>
        )}

        {!loadingPlans && !plansError && (
          <div className={`grid grid-cols-1 ${plans.length === 2 ? 'md:grid-cols-2 max-w-4xl mx-auto' : 'md:grid-cols-3'} gap-6`}>
            {plans.map((plan) => {
              const { raw, discountPct, net } = getPriceForInterval(plan);
              const isRecommended = Boolean(plan.isRecommended);
              const currencySymbol = plan.pricing?.currency === 'INR' || !plan.pricing?.currency ? '₹' : `${plan.pricing.currency} `;
              return (
                <div
                  key={plan._id}
                  data-testid={`plan-card-${plan.code}`}
                  className={`relative rounded-xl border p-6 flex flex-col justify-between gap-6 ${
                    isRecommended
                      ? 'border-[#F24B3D] bg-[#16161A] shadow-xl'
                      : 'border-[#2A2A32] bg-[#111114]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-lg font-bold text-white">{plan.name}</h3>
                        <p className="mt-1 text-xs text-[#9CA0A8]">{plan.description}</p>
                      </div>
                      {(isRecommended || plan.displayLabel) && (
                        <span className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${
                          isRecommended ? 'bg-[#D62E1F] text-white' : 'bg-[#202027] text-[#F5F5F7]'
                        }`}>
                          {plan.displayLabel || 'Recommended'}
                        </span>
                      )}
                    </div>

                    <div className="border-y border-[#202027] py-4">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <div className="text-3xl font-bold mm-tabular text-white">
                          {currencySymbol}
                          {Number(net).toLocaleString('en-IN')}
                          <span className="text-xs font-normal text-[#9CA0A8]"> / {interval.toLowerCase().replace('_', '-')}</span>
                        </div>
                        {discountPct > 0 && raw > net && (
                          <span className="text-xs line-through text-[#9CA0A8] mm-tabular">
                            {currencySymbol}{Number(raw).toLocaleString('en-IN')}
                          </span>
                        )}
                        {discountPct > 0 && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                            Save {discountPct}%
                          </span>
                        )}
                      </div>
                      {Number(plan.pricing?.setupFee || 0) > 0 && (
                        <div className="mt-1 text-xs text-[#C2C5CC]">
                          + {currencySymbol}{Number(plan.pricing.setupFee).toLocaleString('en-IN')} one-time setup fee
                        </div>
                      )}
                      {plan.trialDays > 0 && (
                        <div className="mt-1.5 text-xs font-medium text-emerald-400">
                          Includes {plan.trialDays}-day free trial
                        </div>
                      )}
                    </div>

                    <dl className="space-y-2 text-xs text-[#C2C5CC] mm-tabular">
                      <div className="flex justify-between">
                        <dt className="text-[#9CA0A8]">Branches</dt>
                        <dd className="font-semibold text-white">{formatLimit(plan.limits?.maxBranches)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#9CA0A8]">Active Clients</dt>
                        <dd className="font-semibold text-white">{formatLimit(plan.limits?.maxActiveClients ?? plan.limits?.maxActiveMembers)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#9CA0A8]">Trainers / Employees</dt>
                        <dd className="font-semibold text-white">
                          {formatLimit(plan.limits?.maxTrainers ?? -1)} / {formatLimit(plan.limits?.maxEmployees)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#9CA0A8]">Biometric Devices</dt>
                        <dd className="font-semibold text-white">{formatLimit(plan.limits?.maxBiometricDevices)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#9CA0A8]">Storage Quota</dt>
                        <dd className="font-semibold text-white">{formatLimit(plan.limits?.maxStorageMb, 'MB')}</dd>
                      </div>
                    </dl>

                    <ul className="space-y-2 pt-3 border-t border-[#202027] text-xs text-[#C2C5CC]">
                      {(plan.enabledFeatures || []).map((feat) => (
                        <li key={feat} className="flex items-center gap-2">
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                          <span>{featureMap.get(feat)?.displayName || FEATURE_LABELS[feat] || feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => go(`/register?planId=${plan._id}&interval=${interval}`)}
                    className={`w-full min-h-[44px] rounded-lg py-2.5 text-sm font-semibold cursor-pointer transition-colors ${
                      isRecommended
                        ? 'bg-[#D62E1F] text-white hover:bg-[#BD2417]'
                        : 'border border-[#2A2A32] bg-[#16161A] text-white hover:border-[#F24B3D]'
                    }`}
                  >
                    Choose Plan
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── PLAN COMPARISON MATRIX ── */}
      {plans.length > 0 && (
        <section id="compare" className="border-t border-[#202027] bg-[#111114]">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 space-y-6">
            <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
              Plan Limits &amp; Capabilities Comparison
            </h2>

            <div className="overflow-x-auto rounded-xl border border-[#2A2A32] bg-[#16161A]">
              <table className="mm-table">
                <thead>
                  <tr>
                    <th>Feature / Resource Limit</th>
                    {plans.map((p) => (
                      <th key={p._id} className="text-center text-[#F5F5F7]">
                        {p.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Active Clients', (p) => formatLimit(p.limits?.maxActiveClients ?? p.limits?.maxActiveMembers)],
                    ['Branches', (p) => formatLimit(p.limits?.maxBranches)],
                    ['Trainers', (p) => formatLimit(p.limits?.maxTrainers ?? -1)],
                    ['Employees', (p) => formatLimit(p.limits?.maxEmployees)],
                    ['Administrators', (p) => formatLimit(p.limits?.maxAdmins ?? -1)],
                    ['Biometric Devices', (p) => formatLimit(p.limits?.maxBiometricDevices)],
                    ['Monthly SMS / WhatsApp', (p) => `${formatLimit(p.limits?.maxSmsPerMonth ?? -1)} / ${formatLimit(p.limits?.maxWhatsappPerMonth ?? -1)}`],
                    ['Storage Quota', (p) => formatLimit(p.limits?.maxStorageMb, 'MB')],
                  ].map(([label, getter]) => (
                    <tr key={label}>
                      <td className="font-semibold text-[#F5F5F7]">{label}</td>
                      {plans.map((p) => (
                        <td key={p._id} className="text-center font-mono text-xs text-[#F5F5F7]">
                          {getter(p)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {[
                    ...allFeatureKeys.map((fk) => [
                      featureMap.get(fk)?.displayName || FEATURE_LABELS[fk] || fk,
                      (p) => Array.isArray(p.enabledFeatures) && p.enabledFeatures.includes(fk),
                    ]),
                  ].map(([label, checkFn]) => (
                    <tr key={label}>
                      <td className="text-[#C2C5CC]">{label}</td>
                      {plans.map((p) => (
                        <td key={p._id} className="text-center">
                          {checkFn(p) ? (
                            <Check className="mx-auto h-4 w-4 text-emerald-400" aria-label="Included" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-[#9CA0A8]" aria-label="Not included" />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ── FAQ ── */}
      <section id="faq" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 space-y-6">
        <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-[#202027] rounded-xl border border-[#2A2A32] bg-[#16161A]">
          {FAQS.map((item) => (
            <details key={item.q} className="group p-5">
              <summary className="flex items-center justify-between gap-4 text-sm font-semibold text-[#F5F5F7] cursor-pointer list-none">
                <span>{item.q}</span>
                <ChevronDown className="w-4 h-4 text-[#9CA0A8] shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-[#C2C5CC] leading-relaxed max-w-3xl">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ── FINAL REGISTRATION CTA ── */}
      <section id="contact" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-[#2A2A32] bg-[#111114] p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="font-display text-2xl font-bold uppercase text-white flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-[#F24B3D]" aria-hidden="true" />
              <span>Ready to Onboard Your Gym or Connect eSSL Terminals?</span>
            </h2>
            <p className="text-sm text-[#9CA0A8]">
              Contact our onboarding team for data migration checklists and Windows ADMS Bridge pairing assistance.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 text-sm">
            <a
              href={`mailto:${DEFAULT_SAAS_BRAND.supportEmail}`}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#2A2A32] bg-[#16161A] px-4 py-2.5 font-medium text-white hover:border-[#F24B3D]"
            >
              <Mail className="h-4 w-4 text-[#F24B3D]" aria-hidden="true" />
              <span>{DEFAULT_SAAS_BRAND.supportEmail}</span>
            </a>
            <button
              type="button"
              onClick={() => go('/register')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#D62E1F] px-5 py-2.5 font-semibold text-white hover:bg-[#BD2417] cursor-pointer"
            >
              <span>Start Your Gym</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="border-t border-[#202027] bg-[#09090B]">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#9CA0A8]">
          <div className="flex items-center gap-3">
            <BrandLogo variant="compact" theme="dark" size="sm" />
            <span>© {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.appName}. All rights reserved.</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => go('/terms')} className="hover:text-white cursor-pointer">
              Terms of Service
            </button>
            <button type="button" onClick={() => go('/privacy')} className="hover:text-white cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => go('/login')} className="hover:text-white cursor-pointer">
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
