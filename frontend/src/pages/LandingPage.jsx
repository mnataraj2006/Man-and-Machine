import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  Fingerprint,
  LayoutDashboard,
  Lock,
  Menu,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import saasBillingService from '../services/saasBillingService.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import BrandLogo from '../components/Brand/BrandLogo.jsx';

const FEATURE_LABELS = {
  GYM_ADMINISTRATION: 'Gym Administration Workspace',
  CLIENT_MANAGEMENT: 'Client Directory & Profiles',
  MEMBERSHIP_MANAGEMENT: 'Memberships & Renewals',
  ATTENDANCE_TRACKING: 'Attendance Tracking',
  BIOMETRIC_INTEGRATION: 'Biometric ADMS & Access Sync',
  FINANCIAL_ANALYTICS: 'Finance, Invoices & Expenses',
  EMPLOYEE_MANAGEMENT: 'Employee & Staff Directory',
  TRAINER_MANAGEMENT: 'Trainer & Workout Coaching',
  FITNESS_PROGRESS: 'Client Progress Tracking',
  EMAIL_NOTIFICATIONS: 'Automated Email Notifications',
  SMS_NOTIFICATIONS: 'SMS Alerts',
  WHATSAPP_NOTIFICATIONS: 'WhatsApp Notifications',
  DATA_EXPORTS: 'CSV & Report Exports',
  ADVANCED_REPORTS: 'Advanced Analytics & Reports',
  MULTI_BRANCH: 'Multi-Branch Operations',
  CUSTOM_BRANDING: 'Custom Gym Branding',
  CLIENT_LOGIN: 'Member Website Login',
  CLIENT_PORTAL: 'Personal Member Portal',
  CLIENT_SELF_REGISTRATION: 'Online Member Self-Registration',
  WORKOUT_MANAGEMENT: 'Workout Plans & Sessions',
  API_ACCESS: 'Platform API & Bridge Access',
};

const WORKFLOW_STEPS = [
  { step: '1', label: 'Register a member', detail: 'Create an operational profile or accept online self-registration.' },
  { step: '2', label: 'Assign membership', detail: 'Select a branch-applicable plan with automated validity dates.' },
  { step: '3', label: 'Record payment', detail: 'Generate an invoice and settle via UPI, card, or approved cash.' },
  { step: '4', label: 'Enroll biometrics', detail: 'Map member IDs to connected ADMS biometric terminals.' },
  { step: '5', label: 'Track attendance', detail: 'Capture entry/exit punches with live dashboard visibility.' },
  { step: '6', label: 'View reports', detail: 'Monitor collections, balances, expenses, and renewals.' },
];

const ONBOARDING_STEPS = [
  { num: '01', title: 'Choose your subscription', desc: 'Compare published plans, billing intervals, and resource limits tailored to your gym size.' },
  { num: '02', title: 'Register your gym', desc: 'Enter your business details and owner account credentials with server-verified quote checkout.' },
  { num: '03', title: 'Set up branches & team', desc: 'Configure your branches, membership plans, staff roles, and optional biometric terminals.' },
  { num: '04', title: 'Start managing your gym', desc: 'Onboard members, collect payments, track attendance, and monitor your operations.' },
];

const FAQS = [
  {
    q: 'What is GymOS?',
    a: 'GymOS is a multi-tenant SaaS operating system built for independent gym businesses to manage members, memberships, invoices, collections, staff, attendance, and connected biometric workflows from one workspace.',
  },
  {
    q: 'Who is GymOS designed for?',
    a: 'GymOS serves gym owners, administrators, branch managers, front-desk receptionists, accountants, trainers, employees, and—when enabled by the gym’s subscription—gym members.',
  },
  {
    q: 'How do I register my gym?',
    a: 'Click "Register your gym" to select a published subscription plan and billing interval, enter your business and owner details, review your server-calculated quote, and complete activation.',
  },
  {
    q: 'Can I manage multiple branches?',
    a: 'Yes. Gyms on plans with multi-branch support can manage separate branches, branch-scoped staff access, branch-level financial summaries, and branch attendance from one owner account.',
  },
  {
    q: 'Can members access their own accounts?',
    a: 'Member website login, online self-registration, and the personal client portal are controlled by your gym’s active subscription features and registration policy settings.',
  },
  {
    q: 'Does GymOS support biometric attendance?',
    a: 'Yes, on entitled plans. GymOS supports ADMS-compatible biometric terminal mapping, check-in/check-out attendance tracking, and membership-based access eligibility synchronization.',
  },
  {
    q: 'Can I change my subscription?',
    a: 'Authorized gym owners can view their current plan, usage limits, invoices, and request plan upgrades or changes directly from Subscription & Billing.',
  },
  {
    q: 'What happens when my subscription changes?',
    a: 'Upgrades unlock newly entitled modules immediately. Downgrades enforce the new plan’s feature access and creation limits while preserving existing operational client, membership, financial, and biometric records.',
  },
  {
    q: 'How do members join their gym?',
    a: 'Members of publicly listed gyms with self-registration enabled can search for their gym via "Join your gym", select a branch, and submit registration or activate an existing profile.',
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
  const [heroTab, setHeroTab] = useState('overview');
  const [openFaq, setOpenFaq] = useState(0);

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

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#171717] antialiased selection:bg-[#D62E1F]/15 selection:text-[#171717]">
      {/* ── 1. HEADER ── */}
      <header className="sticky top-0 z-40 border-b border-[#E4E4E7] bg-[#FAFAF8]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center shrink-0"
            aria-label="GymOS Home"
          >
            <BrandLogo variant="horizontal" theme="light" size="md" />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#52525B]" aria-label="Primary navigation">
            <button type="button" onClick={() => scrollToSection('product')} className="hover:text-[#171717] transition-colors cursor-pointer">
              Product
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#171717] transition-colors cursor-pointer">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-[#171717] transition-colors cursor-pointer">
              How it works
            </button>
            <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-[#171717] transition-colors cursor-pointer">
              Pricing
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <button
              type="button"
              onClick={() => go('/login')}
              className="rounded-lg px-3.5 py-2 text-sm font-semibold text-[#171717] hover:bg-[#F1F1EE] transition-colors cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => go('/register-gym')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-4 py-2 text-sm font-semibold text-white hover:bg-[#27272A] transition-colors cursor-pointer"
            >
              Get started <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen((p) => !p)}
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            className="md:hidden inline-flex items-center justify-center rounded-lg border border-[#E4E4E7] bg-white p-2 text-[#171717] cursor-pointer"
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-[#E4E4E7] bg-white px-4 py-4 space-y-2">
            {[
              ['Product', () => scrollToSection('product')],
              ['Features', () => scrollToSection('features')],
              ['How it works', () => scrollToSection('how-it-works')],
              ['Pricing', () => scrollToSection('pricing')],
            ].map(([label, handler]) => (
              <button
                key={label}
                type="button"
                onClick={handler}
                className="block w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium text-[#171717] hover:bg-[#F4F4F5] cursor-pointer"
              >
                {label}
              </button>
            ))}
            <div className="pt-2 border-t border-[#E4E4E7] flex flex-col gap-2">
              <button
                type="button"
                onClick={() => go('/login')}
                className="w-full rounded-lg border border-[#E4E4E7] bg-white px-4 py-2.5 text-sm font-semibold text-[#171717] cursor-pointer"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="w-full rounded-lg bg-[#D62E1F] px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                Register your gym
              </button>
              <button
                type="button"
                onClick={() => go('/register-member')}
                className="w-full rounded-lg px-4 py-2 text-xs font-medium text-[#52525B] hover:text-[#171717] cursor-pointer"
              >
                Join your gym
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* ── 2. HERO SECTION ── */}
        <section className="mx-auto max-w-7xl px-4 pt-14 pb-12 sm:px-6 sm:pt-20 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#D62E1F]">
              THE OPERATING SYSTEM FOR MODERN GYMS
            </p>
            <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-[#171717] sm:text-5xl lg:text-6xl leading-[1.06]">
              Run your gym.
              <br />
              Grow your business.
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base text-[#52525B] sm:text-lg leading-relaxed">
              Everything you need to manage members, memberships, payments, attendance and gym operations — beautifully connected.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#D62E1F] px-6 py-3 text-sm font-semibold text-white hover:bg-[#B91C1C] transition-colors cursor-pointer shadow-sm"
              >
                Register your gym <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-6 py-3 text-sm font-semibold text-[#171717] hover:bg-[#F4F4F5] transition-colors cursor-pointer"
              >
                Explore features
              </button>
            </div>
            <p className="mt-4 text-xs text-[#64748B]">
              Joining an existing gym as a member?{' '}
              <button
                type="button"
                onClick={() => go('/register-member')}
                className="font-semibold text-[#171717] underline underline-offset-4 hover:text-[#D62E1F] cursor-pointer"
              >
                Join your gym
              </button>
            </p>
          </div>

          {/* ── 3. MAIN PRODUCT SHOWCASE (Browser Frame) ── */}
          <div className="mt-12 rounded-2xl border border-[#E4E4E7] bg-white shadow-[0_14px_40px_rgba(15,23,42,0.06)] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] bg-[#F8FAFC] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#E4E4E7]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#E4E4E7]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#E4E4E7]" />
                <span className="ml-2 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-0.5 text-[11px] font-mono text-[#64748B]">
                  app.gymos / admin / dashboard
                </span>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white p-0.5 text-xs">
                {[
                  ['overview', 'Overview'],
                  ['members', 'Members'],
                  ['finance', 'Finance'],
                  ['attendance', 'Attendance'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setHeroTab(key)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                      heroTab === key ? 'bg-[#171717] text-white' : 'text-[#52525B] hover:text-[#171717]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#171717]">
                    {heroTab === 'overview' && 'Gym Operations Overview'}
                    {heroTab === 'members' && 'Client Directory & Validity'}
                    {heroTab === 'finance' && 'Collections, Balances & Expenses'}
                    {heroTab === 'attendance' && 'Attendance & Biometric Access'}
                  </h2>
                  <p className="text-xs text-[#64748B]">Illustrative demonstration workspace · Branch: All Authorized Branches</p>
                </div>
                <span className="rounded-md border border-[#E4E4E7] bg-[#FAFAF8] px-2.5 py-1 text-[11px] font-medium text-[#52525B]">
                  Sample Demonstration Data
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { label: 'Active Clients', val: '184', hint: 'Operational profiles' },
                  { label: 'Active Memberships', val: '162', hint: '11 expiring in 7 days' },
                  { label: 'Confirmed Collections', val: '₹5,000', hint: 'Out of ₹6,000 invoiced' },
                  { label: 'Outstanding Balance', val: '₹1,000', hint: '1 pending invoice' },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-xl border border-[#E4E4E7] bg-[#FAFAF8] p-3.5">
                    <div className="text-xs font-medium text-[#64748B]">{kpi.label}</div>
                    <div className="mt-1 text-xl font-bold text-[#171717] tabular-nums">{kpi.val}</div>
                    <div className="mt-0.5 text-[11px] text-[#64748B]">{kpi.hint}</div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E4E4E7]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4E4E7] bg-[#F8FAFC] text-[#52525B]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Member / Record</th>
                      <th className="px-4 py-2.5 font-semibold">Branch</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold text-right tabular-nums">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] bg-white text-[#171717]">
                    {heroTab === 'finance' ? (
                      <>
                        <tr><td className="px-4 py-2.5 font-medium">INV-1042 · Quarterly Membership</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5"><span className="text-amber-700 font-medium">Partially Paid</span></td><td className="px-4 py-2.5 text-right font-mono tabular-nums">₹3,000 / ₹4,000</td></tr>
                        <tr><td className="px-4 py-2.5 font-medium">INV-1043 · Personal Training</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5"><span className="text-emerald-700 font-medium">Paid</span></td><td className="px-4 py-2.5 text-right font-mono tabular-nums">₹2,000 / ₹2,000</td></tr>
                        <tr><td className="px-4 py-2.5 font-medium">EXP-0218 · Equipment Maintenance</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5 text-[#52525B]">Active Expense</td><td className="px-4 py-2.5 text-right font-mono tabular-nums">₹1,200</td></tr>
                      </>
                    ) : heroTab === 'attendance' ? (
                      <>
                        <tr><td className="px-4 py-2.5 font-medium">Aarav Sharma · Entry Gate</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5 text-emerald-700 font-medium">CHECK_IN</td><td className="px-4 py-2.5 text-right font-mono tabular-nums">06:42 AM</td></tr>
                        <tr><td className="px-4 py-2.5 font-medium">Divya Nair · Exit Gate</td><td className="px-4 py-2.5 text-[#64748B]">North Annex</td><td className="px-4 py-2.5 text-[#52525B] font-medium">CHECK_OUT</td><td className="px-4 py-2.5 text-right font-mono tabular-nums">08:05 AM</td></tr>
                        <tr><td className="px-4 py-2.5 font-medium">Karthik R · Entry Gate</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5 text-emerald-700 font-medium">CHECK_IN</td><td className="px-4 py-2.5 text-right font-mono tabular-nums">08:19 AM</td></tr>
                      </>
                    ) : (
                      <>
                        <tr><td className="px-4 py-2.5 font-medium">GYM-0142 · Aarav Sharma</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5 text-emerald-700 font-medium">Active</td><td className="px-4 py-2.5 text-right tabular-nums">28 days left</td></tr>
                        <tr><td className="px-4 py-2.5 font-medium">GYM-0143 · Divya Nair</td><td className="px-4 py-2.5 text-[#64748B]">North Annex</td><td className="px-4 py-2.5 text-amber-700 font-medium">Expiring Soon</td><td className="px-4 py-2.5 text-right tabular-nums">3 days left</td></tr>
                        <tr><td className="px-4 py-2.5 font-medium">GYM-0144 · Walk-in Member</td><td className="px-4 py-2.5 text-[#64748B]">Main Studio</td><td className="px-4 py-2.5 text-emerald-700 font-medium">Active (No Login)</td><td className="px-4 py-2.5 text-right tabular-nums">45 days left</td></tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* ── 4. PRODUCT VALUE SECTION ── */}
        <section id="product" className="border-t border-[#E4E4E7] bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <h2 className="text-3xl font-bold tracking-[-0.025em] text-[#171717] sm:text-4xl">
                One platform. Every part of your gym.
              </h2>
              <p className="mt-4 text-base text-[#52525B] leading-relaxed">
                Replace disconnected spreadsheets, manual receipt books, and separate attendance logs with a single multi-tenant system built around how gyms actually operate.
              </p>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              {[
                ['Member registration', 'Support front-desk walk-in profiles without website logins, or enable online self-registration on entitled plans.'],
                ['Membership lifecycle', 'Track active plans, upcoming expiries, renewals, and historical records without overwriting past purchases.'],
                ['Payments & invoicing', 'Separate invoiced totals, confirmed collections, cash approvals, outstanding balances, and expenses.'],
                ['Biometrics & attendance', 'Log check-ins and check-outs, sync access eligibility, and review live attendance notifications.'],
                ['Trainers & employees', 'Manage branch staff, trainer assignments, workout templates, schedules, and role permissions.'],
                ['Client portal', 'Give eligible members visibility into validity, attendance history, workouts, and trainer bookings.'],
              ].map(([title, desc]) => (
                <div key={title} className="border-t border-[#E4E4E7] pt-4">
                  <h3 className="text-sm font-semibold text-[#171717]">{title}</h3>
                  <p className="mt-1.5 text-sm text-[#64748B] leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 5. FEATURE SHOWCASE SECTIONS ── */}
        <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8 space-y-20">
          {/* Feature 1: Member & Membership Management */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D62E1F]">
                <Users className="h-4 w-4" aria-hidden="true" /> Members &amp; Memberships
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#171717]">
                Every member. Every membership. In one place.
              </h2>
              <p className="text-sm sm:text-base text-[#52525B] leading-relaxed">
                Keep operational client profiles independent from website login accounts. Register walk-in members at the front desk, assign plans, track upcoming expiries, and process renewals cleanly.
              </p>
              <ul className="space-y-2 text-sm text-[#52525B]">
                <li className="flex items-center gap-2"><Check className="h-4 w-4 text-[#D62E1F]" /> Branch-scoped member directory &amp; Client 360 history</li>
                <li className="flex items-center gap-2"><Check className="h-4 w-4 text-[#D62E1F]" /> Active, expiring, and expired membership tracking</li>
                <li className="flex items-center gap-2"><Check className="h-4 w-4 text-[#D62E1F]" /> Optional account activation preserving past invoices</li>
              </ul>
            </div>
            <div className="lg:col-span-7 rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
                <span className="text-xs font-semibold text-[#171717]">Client Profile · GYM-0144</span>
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Active Membership</span>
              </div>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg bg-[#FAFAF8] p-3 border border-[#E4E4E7]"><div className="text-[#64748B]">Current Plan</div><div className="mt-1 font-semibold text-[#171717]">Quarterly Pro</div></div>
                <div className="rounded-lg bg-[#FAFAF8] p-3 border border-[#E4E4E7]"><div className="text-[#64748B]">Website Access</div><div className="mt-1 font-semibold text-[#171717]">Not Created</div></div>
                <div className="rounded-lg bg-[#FAFAF8] p-3 border border-[#E4E4E7]"><div className="text-[#64748B]">Expiry Date</div><div className="mt-1 font-semibold text-[#171717] tabular-nums">18 Jan 2027</div></div>
              </div>
            </div>
          </div>

          {/* Feature 2: Attendance & Biometric Integration */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 order-2 lg:order-1 rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
                <span className="text-xs font-semibold text-[#171717]">Connected Access &amp; Attendance</span>
                <span className="text-[11px] font-mono text-[#64748B]">ADMS Bridge Sync</span>
              </div>
              {[
                ['Main Entry Terminal', 'CHECK_IN · Verified Membership', 'Synced'],
                ['Main Exit Terminal', 'CHECK_OUT · Event Recorded', 'Synced'],
                ['Enrollment Queue', 'User Mapping & Consent Recorded', 'Pending Physical Scan'],
              ].map(([dev, detail, state]) => (
                <div key={dev} className="flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-[#FAFAF8] px-3.5 py-2.5 text-xs">
                  <div><div className="font-semibold text-[#171717]">{dev}</div><div className="text-[#64748B]">{detail}</div></div>
                  <span className="font-medium text-[#171717]">{state}</span>
                </div>
              ))}
            </div>
            <div className="lg:col-span-5 order-1 lg:order-2 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D62E1F]">
                <Fingerprint className="h-4 w-4" aria-hidden="true" /> Attendance &amp; Biometrics
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#171717]">
                Effortless attendance. Connected access.
              </h2>
              <p className="text-sm sm:text-base text-[#52525B] leading-relaxed">
                Track genuine check-in and check-out events with duplicate-retry protection, real-time admin notifications, and membership-based access eligibility for supported ADMS biometric devices.
              </p>
            </div>
          </div>

          {/* Feature 3: Finance & Payments */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D62E1F]">
                <CreditCard className="h-4 w-4" aria-hidden="true" /> Finance &amp; Payments
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#171717]">
                Know exactly where your business stands.
              </h2>
              <p className="text-sm sm:text-base text-[#52525B] leading-relaxed">
                Separate invoiced totals, confirmed collections, pending cash approvals, outstanding balances, and branch expenses—kept strictly isolated from platform SaaS billing.
              </p>
            </div>
            <div className="lg:col-span-7 rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-sm">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                {[
                  ['Total Invoiced', '₹6,000'],
                  ['Confirmed Collections', '₹5,000'],
                  ['Outstanding Balance', '₹1,000'],
                  ['Recorded Expenses', '₹1,200'],
                  ['Net Collections', '₹3,800'],
                  ['Cash Approvals', 'Controlled'],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-[#E4E4E7] bg-[#FAFAF8] p-3">
                    <div className="text-[#64748B]">{k}</div>
                    <div className="mt-1 text-base font-bold text-[#171717] tabular-nums">{v}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Feature 4 & 5: Staff/Trainer & Client Engagement */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="rounded-2xl border border-[#E4E4E7] bg-white p-6 sm:p-8 space-y-4">
              <h2 className="text-xl sm:text-2xl font-bold text-[#171717]">Keep your entire team connected.</h2>
              <p className="text-sm text-[#52525B] leading-relaxed">
                Manage trainers, receptionists, accountants, branch managers, and employees with role-based permissions, client assignments, schedules, and workout plan publishing.
              </p>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAF8] p-4 text-xs space-y-2">
                <div className="flex justify-between"><span className="font-semibold text-[#171717]">Trainer Portal</span><span className="text-[#64748B]">Assigned Clients · Workouts · Sessions</span></div>
                <div className="flex justify-between"><span className="font-semibold text-[#171717]">Employee Directory</span><span className="text-[#64748B]">Branches · Roles · Attendance</span></div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4E4E7] bg-white p-6 sm:p-8 space-y-4">
              <h2 className="text-xl sm:text-2xl font-bold text-[#171717]">A better experience for every member.</h2>
              <p className="text-sm text-[#52525B] leading-relaxed">
                On plans with client-facing entitlements enabled, members receive a mobile-friendly portal for membership validity, attendance history, assigned workouts, trainer info, and progress.
              </p>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAF8] p-4 text-xs space-y-2">
                <div className="flex justify-between"><span className="font-semibold text-[#171717]">Client Portal</span><span className="text-[#64748B]">Subscription-Entitled Access</span></div>
                <div className="flex justify-between"><span className="font-semibold text-[#171717]">Gym-Controlled</span><span className="text-[#64748B]">Configurable registration &amp; approval</span></div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 6. CONNECTED WORKFLOW & MULTI-BRANCH ── */}
        <section className="border-y border-[#E4E4E7] bg-white py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-12">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#171717]">Connected operations from day one</h2>
              <p className="mt-2 text-sm text-[#52525B]">Every step updates the same tenant ledger and member record automatically.</p>
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                {WORKFLOW_STEPS.map((w) => (
                  <div key={w.step} className="rounded-xl border border-[#E4E4E7] bg-[#FAFAF8] p-4">
                    <div className="text-xs font-mono font-semibold text-[#D62E1F]">0{w.step}</div>
                    <div className="mt-1 text-sm font-semibold text-[#171717]">{w.label}</div>
                    <p className="mt-1 text-xs text-[#64748B] leading-relaxed">{w.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4E4E7] bg-[#FAFAF8] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-2xl space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#171717]">
                  <Building2 className="h-4 w-4 text-[#D62E1F]" aria-hidden="true" /> Multi-Branch Operations
                </div>
                <h3 className="text-xl font-bold text-[#171717]">Centralized control across every location</h3>
                <p className="text-sm text-[#52525B]">
                  Filter dashboards, members, staff, attendance, biometric devices, and financial summaries by branch—subject to your active subscription branch limits.
                </p>
              </div>
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="shrink-0 rounded-lg border border-[#E4E4E7] bg-white px-5 py-2.5 text-sm font-semibold text-[#171717] hover:bg-[#F4F4F5] transition-colors cursor-pointer"
              >
                View plan limits
              </button>
            </div>
          </div>
        </section>

        {/* ── 7. HOW IT WORKS ── */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#171717]">Get your gym running cleanly</h2>
            <p className="mt-2 text-sm sm:text-base text-[#52525B]">A structured four-step onboarding flow from subscription selection to daily operations.</p>
          </div>
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {ONBOARDING_STEPS.map((s) => (
              <div key={s.num} className="rounded-xl border border-[#E4E4E7] bg-white p-5">
                <span className="text-xs font-mono font-semibold text-[#D62E1F]">{s.num}</span>
                <h3 className="mt-2 text-base font-semibold text-[#171717]">{s.title}</h3>
                <p className="mt-1.5 text-sm text-[#64748B] leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── 8. DYNAMIC PRICING SECTION ── */}
        <section id="pricing" className="border-t border-[#E4E4E7] bg-white py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div>
                <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-[#171717]">
                  Powerful software. Straightforward pricing.
                </h2>
                <p className="mt-2 text-sm sm:text-base text-[#52525B]">
                  Published live from GymOS platform configuration. Upgrade or adjust plans as your gym grows.
                </p>
              </div>

              <div className="inline-flex rounded-lg border border-[#E4E4E7] bg-[#FAFAF8] p-1 text-xs font-semibold">
                {[
                  ['MONTHLY', 'Monthly'],
                  ['QUARTERLY', 'Quarterly'],
                  ['HALF_YEARLY', 'Half-Yearly'],
                  ['ANNUAL', 'Annual'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setInterval(key)}
                    className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
                      interval === key ? 'bg-[#171717] text-white' : 'text-[#52525B] hover:text-[#171717]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {loadingPlans ? (
              <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2].map((n) => (
                  <div key={n} className="h-80 rounded-2xl border border-[#E4E4E7] bg-[#FAFAF8] animate-pulse" />
                ))}
              </div>
            ) : plansError ? (
              <div className="mt-10 rounded-xl border border-red-200 bg-red-50 p-6 flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-red-800">{plansError}</p>
                <button
                  type="button"
                  onClick={loadPlans}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-800 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            ) : plans.length === 0 ? (
              <div className="mt-10 rounded-xl border border-[#E4E4E7] bg-[#FAFAF8] p-8 text-center text-sm text-[#64748B]">
                No published subscription plans are currently available.
              </div>
            ) : (
              <div className={`mt-10 grid grid-cols-1 gap-6 ${plans.length === 2 ? 'md:grid-cols-2 max-w-4xl mx-auto' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
                {plans.map((plan) => {
                  const { raw, discountPct, net } = getPriceForInterval(plan);
                  const currency = plan.pricing?.currency === 'USD' ? '$' : '₹';
                  const features = Array.isArray(plan.enabledFeatures) ? plan.enabledFeatures : [];
                  return (
                    <div
                      key={plan._id || plan.code}
                      className={`flex flex-col justify-between rounded-2xl border p-6 sm:p-8 ${
                        plan.isRecommended
                          ? 'border-[#171717] bg-[#FAFAF8] shadow-sm'
                          : 'border-[#E4E4E7] bg-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xl font-bold text-[#171717]">{plan.name}</h3>
                          {plan.isRecommended && (
                            <span className="rounded-md bg-[#D62E1F] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                              Recommended
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-sm text-[#52525B] min-h-[40px]">{plan.description}</p>

                        <div className="mt-5 flex items-baseline gap-2">
                          <span className="text-3xl sm:text-4xl font-bold text-[#171717] tabular-nums">
                            {currency}{net.toLocaleString('en-IN')}
                          </span>
                          <span className="text-xs text-[#64748B]">/ {interval.toLowerCase().replace('_', '-')}</span>
                          {discountPct > 0 && raw > net && (
                            <span className="ml-1 text-xs font-medium text-emerald-700">Save {discountPct}%</span>
                          )}
                        </div>

                        <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl border border-[#E4E4E7] bg-white p-3 text-xs">
                          <div><span className="text-[#64748B]">Branches:</span> <strong className="text-[#171717]">{formatLimit(plan.limits?.maxBranches)}</strong></div>
                          <div><span className="text-[#64748B]">Members:</span> <strong className="text-[#171717]">{formatLimit(plan.limits?.maxActiveMembers ?? plan.limits?.maxActiveClients)}</strong></div>
                          <div><span className="text-[#64748B]">Staff:</span> <strong className="text-[#171717]">{formatLimit(plan.limits?.maxEmployees ?? plan.limits?.maxStaffUsers)}</strong></div>
                          <div><span className="text-[#64748B]">Devices:</span> <strong className="text-[#171717]">{formatLimit(plan.limits?.maxBiometricDevices)}</strong></div>
                        </div>

                        <ul className="mt-5 space-y-2 text-xs text-[#52525B]">
                          {features.slice(0, 8).map((fk) => (
                            <li key={fk} className="flex items-start gap-2">
                              <Check className="h-4 w-4 shrink-0 text-[#D62E1F]" aria-hidden="true" />
                              <span>{featureMap.get(fk)?.name || FEATURE_LABELS[fk] || fk}</span>
                            </li>
                          ))}
                          {features.length > 8 && (
                            <li className="text-[11px] font-medium text-[#64748B] pl-6">
                              + {features.length - 8} additional capabilities included
                            </li>
                          )}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => go(`/register-gym?plan=${encodeURIComponent(plan.code)}&interval=${interval}`)}
                        className={`mt-7 w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                          plan.isRecommended
                            ? 'bg-[#D62E1F] text-white hover:bg-[#B91C1C]'
                            : 'bg-[#171717] text-white hover:bg-[#27272A]'
                        }`}
                      >
                        Register with {plan.name}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* ── 9. TRUST & RELIABILITY ── */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-[#E4E4E7] bg-white p-6 sm:p-10 grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              [ShieldCheck, 'Isolated Tenant Data', 'Every gym organization operates with tenant-scoped data boundaries, branch access controls, and separate commercial billing.'],
              [Lock, 'Role-Based Permissions', 'Granular permissions separate owners, administrators, branch managers, receptionists, accountants, trainers, and members.'],
              [LayoutDashboard, 'Configurable Entitlements', 'Subscription plans govern feature availability and resource quotas without altering operational member histories.'],
            ].map(([Icon, title, desc]) => (
              <div key={title} className="space-y-2">
                <Icon className="h-5 w-5 text-[#D62E1F]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#171717]">{title}</h3>
                <p className="text-xs text-[#64748B] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── 10. FAQ ACCORDION ── */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#171717]">Frequently asked questions</h2>
          <div className="mt-6 divide-y divide-[#E4E4E7] border-y border-[#E4E4E7] bg-white rounded-xl px-5">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="flex w-full items-center justify-between gap-4 text-left text-sm font-semibold text-[#171717] cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-[#64748B] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && <p className="mt-2.5 text-sm text-[#52525B] leading-relaxed">{item.a}</p>}
                </div>
              );
            })}
          </div>
        </section>

        {/* ── 11. FINAL CTA ── */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-[#E4E4E7] bg-white px-6 py-12 sm:px-12 text-center shadow-sm">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#171717]">Your next chapter starts with GymOS.</h2>
            <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-[#52525B]">
              Bring your members, team and business operations together in one connected workspace.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#D62E1F] px-6 py-3 text-sm font-semibold text-white hover:bg-[#B91C1C] transition-colors cursor-pointer"
              >
                Register your gym <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go('/login')}
                className="text-sm font-semibold text-[#171717] underline underline-offset-4 hover:text-[#D62E1F] cursor-pointer"
              >
                Already using GymOS? Sign in.
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* ── 12. LIGHT FOOTER ── */}
      <footer className="border-t border-[#E4E4E7] bg-white py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
          <div className="space-y-3">
            <BrandLogo variant="horizontal" theme="light" size="sm" />
            <p className="text-xs text-[#64748B] leading-relaxed">
              Multi-tenant gym management SaaS for memberships, collections, attendance, staff, and connected client experiences.
            </p>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#171717]">Product</h3>
            <ul className="mt-3 space-y-2 text-xs text-[#52525B]">
              <li><button type="button" onClick={() => scrollToSection('product')} className="hover:text-[#171717] cursor-pointer">Overview</button></li>
              <li><button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#171717] cursor-pointer">Features</button></li>
              <li><button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-[#171717] cursor-pointer">How it works</button></li>
              <li><button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-[#171717] cursor-pointer">Pricing</button></li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#171717]">Get Started</h3>
            <ul className="mt-3 space-y-2 text-xs text-[#52525B]">
              <li><button type="button" onClick={() => go('/signup')} className="hover:text-[#171717] cursor-pointer">Signup options</button></li>
              <li><button type="button" onClick={() => go('/register-gym')} className="hover:text-[#171717] cursor-pointer">Register your gym</button></li>
              <li><button type="button" onClick={() => go('/register-member')} className="hover:text-[#171717] cursor-pointer">Join your gym</button></li>
              <li><button type="button" onClick={() => go('/login')} className="hover:text-[#171717] cursor-pointer">Sign in</button></li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#171717]">Legal</h3>
            <ul className="mt-3 space-y-2 text-xs text-[#52525B]">
              <li><button type="button" onClick={() => go('/terms')} className="hover:text-[#171717] cursor-pointer">Terms of Service</button></li>
              <li><button type="button" onClick={() => go('/privacy')} className="hover:text-[#171717] cursor-pointer">Privacy Policy</button></li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-10 max-w-7xl border-t border-[#E4E4E7] px-4 pt-6 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
          <span>© {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.appName}. All rights reserved.</span>
          <span>Multi-Tenant Gym Operations Platform</span>
        </div>
      </footer>
    </div>
  );
}
