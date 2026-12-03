import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarCheck,
  Check,
  CreditCard,
  Dumbbell,
  Fingerprint,
  HelpCircle,
  Lock,
  Mail,
  Menu,
  MessageCircle,
  Phone,
  Receipt,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Minus,
} from 'lucide-react';
import saasBillingService from '../services/saasBillingService.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';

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

const CORE_CAPABILITIES = [
  {
    icon: Users,
    title: 'Member & Lifecycle CRM',
    desc: 'Walk-in onboarding, member profiles, active/expired tracking, and self-service athlete portals.',
  },
  {
    icon: CreditCard,
    title: 'Memberships & Plans',
    desc: 'Flexible durations, branch-specific pricing, pause/resume workflows, and automated renewal alerts.',
  },
  {
    icon: Fingerprint,
    title: 'Biometric ADMS & Access',
    desc: 'Native eSSL / ZKTeco X2008 ADMS push integration with membership-gated door access.',
  },
  {
    icon: CalendarCheck,
    title: 'Attendance & Coaching',
    desc: 'Real-time check-ins, trainer assignments, workout plans, session scheduling, and progress logs.',
  },
  {
    icon: Receipt,
    title: 'Finance & GST Invoices',
    desc: 'Branch-level collections, cash approvals, itemized invoices, receipts, and expense ledgers.',
  },
  {
    icon: BarChart3,
    title: 'Reports & Multi-Branch',
    desc: 'Unified HQ visibility across branches with revenue, retention, attendance, and staff reports.',
  },
];

const formatLimit = (val, unit = '') => {
  if (val === undefined || val === null) return '—';
  if (Number(val) < 0) return 'Unlimited';
  return `${Number(val).toLocaleString('en-IN')}${unit ? ` ${unit}` : ''}`;
};

export default function LandingPage({ onNavigate }) {
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState('');
  const [interval, setInterval] = useState('MONTHLY');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadPlans = async () => {
    setLoadingPlans(true);
    setPlansError('');
    try {
      const res = await saasBillingService.getPublicPlans();
      setPlans(Array.isArray(res.plans) ? res.plans : []);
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
    if (interval === 'ANNUAL') return plan?.pricing?.annual ?? 0;
    if (interval === 'QUARTERLY') return plan?.pricing?.quarterly ?? 0;
    return plan?.pricing?.monthly ?? 0;
  };

  const allFeatureKeys = Array.from(
    new Set(plans.flatMap((p) => (Array.isArray(p.enabledFeatures) ? p.enabledFeatures : [])))
  );

  return (
    <div className="min-h-screen bg-[#090909] text-[#F5F5F5] selection:bg-[#EB3E2E] selection:text-white">
      {/* ── HEADER ── */}
      <header className="sticky top-0 z-40 border-b border-[#242424] bg-[#090909]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#EB3E2E]/40 bg-[#EB3E2E]/15 text-[#EB3E2E]">
              <Dumbbell className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span
                className="text-base font-bold uppercase tracking-tight text-white leading-none"
                style={{ fontFamily: "'Oswald', sans-serif" }}
              >
                {DEFAULT_SAAS_BRAND.appName}
              </span>
              <span className="text-[9px] uppercase tracking-widest text-[#EB3E2E] font-semibold">
                GYM SAAS OPERATING SYSTEM
              </span>
            </div>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold uppercase tracking-wider text-[#B8B8B8]">
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-white cursor-pointer">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-white cursor-pointer">
              How It Works
            </button>
            <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-white cursor-pointer">
              Pricing
            </button>
            <button type="button" onClick={() => scrollToSection('compare')} className="hover:text-white cursor-pointer">
              Compare
            </button>
            <button type="button" onClick={() => scrollToSection('contact')} className="hover:text-white cursor-pointer">
              Support
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <button
              type="button"
              onClick={() => go('/login')}
              className="rounded-xl border border-[#303030] bg-[#141414] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#E5E5E5] hover:border-[#EB3E2E] cursor-pointer transition"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => go('/register')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#d63425] cursor-pointer transition"
            >
              <span>Start Your Gym</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label="Toggle menu"
            className="md:hidden flex h-10 w-10 items-center justify-center rounded-xl border border-[#303030] bg-[#141414] text-white"
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-[#242424] bg-[#111111] px-4 py-4 space-y-3 text-xs font-semibold uppercase tracking-wider">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => scrollToSection('features')} className="rounded-lg bg-[#181818] py-2.5 text-[#D0D0D0]">
                Features
              </button>
              <button type="button" onClick={() => scrollToSection('pricing')} className="rounded-lg bg-[#181818] py-2.5 text-[#D0D0D0]">
                Pricing
              </button>
              <button type="button" onClick={() => scrollToSection('compare')} className="rounded-lg bg-[#181818] py-2.5 text-[#D0D0D0]">
                Compare
              </button>
              <button type="button" onClick={() => scrollToSection('contact')} className="rounded-lg bg-[#181818] py-2.5 text-[#D0D0D0]">
                Support
              </button>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => go('/login')}
                className="flex-1 rounded-xl border border-[#303030] bg-[#181818] py-2.5 text-white"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => go('/register')}
                className="flex-1 rounded-xl bg-[#EB3E2E] py-2.5 text-white"
              >
                Start Your Gym
              </button>
            </div>
          </div>
        )}
      </header>

      {/* ── HERO ── */}
      <section className="relative overflow-hidden border-b border-[#1E1E1E]">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-[#EB3E2E]/15 blur-3xl" />
          <div className="absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-[#EB3E2E]/10 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="mx-auto max-w-3xl text-center space-y-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#EB3E2E]/35 bg-[#EB3E2E]/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-widest text-[#EB3E2E]">
              <Sparkles className="h-3.5 w-3.5" /> Built for Modern Gyms &amp; Multi-Branch Chains
            </span>
            <h1
              className="text-4xl font-bold uppercase tracking-tight text-white sm:text-5xl lg:text-6xl"
              style={{ fontFamily: "'Oswald', sans-serif", lineHeight: 1.06 }}
            >
              Run Your Entire Gym Empire From One Command Center.
            </h1>
            <p className="text-sm sm:text-base text-[#B8B8B8] leading-relaxed">
              Manage members, memberships, trainers, staff, GST invoicing, financial analytics, and live eSSL/ZKTeco
              biometric door access in a single multi-tenant SaaS platform.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => go('/register')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#EB3E2E] px-7 py-3.5 text-xs font-bold uppercase tracking-wider text-white shadow-lg shadow-[#EB3E2E]/25 hover:bg-[#d63425] cursor-pointer transition"
              >
                <span>Start Your Gym</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => go('/login')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-[#303030] bg-[#141414] px-7 py-3.5 text-xs font-bold uppercase tracking-wider text-white hover:border-[#EB3E2E] cursor-pointer transition"
              >
                <Lock className="h-4 w-4 text-[#EB3E2E]" />
                <span>Sign In</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-8 text-left">
              {[
                ['Isolated Tenants', 'Dedicated gym workspace & branding'],
                ['Biometric Ready', 'Real-time ADMS & relay gating'],
                ['GST & Finance', 'Automated invoices & collections'],
                ['Role Portals', 'Admin, Trainer & Member apps'],
              ].map(([title, sub]) => (
                <div key={title} className="rounded-xl border border-[#242424] bg-[#121212] p-3.5">
                  <div className="text-xs font-bold uppercase text-white">{title}</div>
                  <div className="mt-1 text-[11px] text-[#8E8E8E]">{sub}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── CAPABILITIES ── */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 text-center space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#EB3E2E]">Platform Capabilities</span>
          <h2 className="text-2xl sm:text-3xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
            Everything Required to Scale Your Fitness Business
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {CORE_CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div key={cap.title} className="rounded-2xl border border-[#262626] bg-[#121212] p-6 space-y-3 hover:border-[#EB3E2E]/50 transition">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EB3E2E]/15 text-[#EB3E2E]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold uppercase text-white">{cap.title}</h3>
                <p className="text-xs text-[#A8A8A8] leading-relaxed">{cap.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── HOW IT WORKS ── */}
      <section id="how-it-works" className="border-y border-[#1E1E1E] bg-[#0D0D0D]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="mb-10 text-center space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#EB3E2E]">How It Works</span>
            <h2 className="text-2xl sm:text-3xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
              Launch Your Gym Workspace in Minutes
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ['01', 'Choose Your Plan', 'Compare live subscription tiers, member limits, and biometric entitlements.'],
              ['02', 'Register Business & Branch', 'Enter your gym details, owner credentials, and primary branch location.'],
              ['03', 'Verified Activation', 'Complete server-verified SaaS payment to provision your isolated workspace.'],
              ['04', 'Onboard & Operate', 'Configure plans, add staff & members, and connect biometric hardware.'],
            ].map(([num, title, desc]) => (
              <div key={num} className="rounded-2xl border border-[#242424] bg-[#141414] p-5 space-y-2">
                <span className="font-mono text-xs font-bold text-[#EB3E2E]">STEP {num}</span>
                <h3 className="text-sm font-bold uppercase text-white">{title}</h3>
                <p className="text-xs text-[#A0A0A0] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── LIVE PRICING ── */}
      <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center text-center gap-4 mb-10">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#EB3E2E]">Subscription Pricing</span>
          <h2 className="text-2xl sm:text-3xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
            Transparent Plans Built for Every Stage
          </h2>
          <div className="inline-flex rounded-xl border border-[#2E2E2E] bg-[#141414] p-1 text-xs">
            {['MONTHLY', 'QUARTERLY', 'ANNUAL'].map((intv) => (
              <button
                key={intv}
                type="button"
                onClick={() => setInterval(intv)}
                className={`rounded-lg px-4 py-1.5 font-bold uppercase cursor-pointer transition ${
                  interval === intv ? 'bg-[#EB3E2E] text-white' : 'text-[#A0A0A0] hover:text-white'
                }`}
              >
                {intv}
              </button>
            ))}
          </div>
        </div>

        {loadingPlans && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-96 rounded-2xl border border-[#242424] bg-[#141414]" />
            ))}
          </div>
        )}

        {!loadingPlans && plansError && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center space-y-3">
            <p className="text-xs text-rose-300">{plansError}</p>
            <button
              type="button"
              onClick={loadPlans}
              className="rounded-xl bg-[#EB3E2E] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
            >
              Retry Loading Plans
            </button>
          </div>
        )}

        {!loadingPlans && !plansError && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {plans.map((plan, idx) => {
              const price = getPriceForInterval(plan);
              const isRecommended = plan.code === 'PROFESSIONAL' || (plans.length >= 3 && idx === 1);
              return (
                <div
                  key={plan._id}
                  data-testid={`plan-card-${plan.code}`}
                  className={`relative rounded-2xl border p-6 flex flex-col justify-between gap-6 ${
                    isRecommended
                      ? 'border-[#EB3E2E] bg-gradient-to-b from-[#EB3E2E]/10 to-[#141414]'
                      : 'border-[#282828] bg-[#121212]'
                  }`}
                >
                  {isRecommended && (
                    <span className="absolute -top-3 right-5 rounded-full bg-[#EB3E2E] px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      Recommended
                    </span>
                  )}

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-bold uppercase text-white">{plan.name}</h3>
                      <p className="mt-1 text-xs text-[#A5A5A5]">{plan.description}</p>
                    </div>

                    <div className="border-y border-[#242424] py-4">
                      <div className="text-3xl font-bold font-mono text-white">
                        {plan.pricing?.currency || 'INR'} {Number(price).toLocaleString('en-IN')}
                        <span className="text-xs font-normal text-[#8E8E8E]"> / {interval.toLowerCase()}</span>
                      </div>
                      {plan.trialDays > 0 && (
                        <div className="mt-1 text-[11px] font-semibold text-emerald-400">
                          Includes {plan.trialDays}-day trial eligibility
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 text-xs text-[#D4D4D4]">
                      <div className="flex justify-between">
                        <span className="text-[#8E8E8E]">Branches</span>
                        <span className="font-mono font-semibold">{formatLimit(plan.limits?.maxBranches)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#8E8E8E]">Active Members</span>
                        <span className="font-mono font-semibold">{formatLimit(plan.limits?.maxActiveMembers)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#8E8E8E]">Employees &amp; Trainers</span>
                        <span className="font-mono font-semibold">{formatLimit(plan.limits?.maxEmployees)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#8E8E8E]">Biometric Devices</span>
                        <span className="font-mono font-semibold">{formatLimit(plan.limits?.maxBiometricDevices)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#8E8E8E]">Storage</span>
                        <span className="font-mono font-semibold">{formatLimit(plan.limits?.maxStorageMb, 'MB')}</span>
                      </div>
                    </div>

                    <ul className="space-y-2 pt-2 border-t border-[#242424] text-xs text-[#CFCFCF]">
                      {(plan.enabledFeatures || []).map((feat) => (
                        <li key={feat} className="flex items-center gap-2">
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          <span>{FEATURE_LABELS[feat] || feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => go(`/register?planId=${plan._id}&interval=${interval}`)}
                    className={`w-full rounded-xl py-3 text-xs font-bold uppercase tracking-wider cursor-pointer transition ${
                      isRecommended
                        ? 'bg-[#EB3E2E] text-white hover:bg-[#d63425]'
                        : 'border border-[#343434] bg-[#1B1B1B] text-white hover:border-[#EB3E2E]'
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
        <section id="compare" className="border-t border-[#1E1E1E] bg-[#0D0D0D]">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 space-y-6">
            <div className="text-center space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#EB3E2E]">Compare Plans</span>
              <h2 className="text-2xl sm:text-3xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
                Entitlements &amp; Limits Breakdown
              </h2>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[#262626] bg-[#121212]">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#242424] text-left text-[#8E8E8E] uppercase">
                    <th className="p-4">Feature / Limit</th>
                    {plans.map((p) => (
                      <th key={p._id} className="p-4 text-center text-white font-bold">
                        {p.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Active Members', (p) => formatLimit(p.limits?.maxActiveMembers)],
                    ['Branches', (p) => formatLimit(p.limits?.maxBranches)],
                    ['Employees & Trainers', (p) => formatLimit(p.limits?.maxEmployees)],
                    ['Biometric Devices', (p) => formatLimit(p.limits?.maxBiometricDevices)],
                    ['Storage Quota', (p) => formatLimit(p.limits?.maxStorageMb, 'MB')],
                  ].map(([label, getter]) => (
                    <tr key={label} className="border-b border-[#1E1E1E]">
                      <td className="p-4 font-semibold text-[#D4D4D4]">{label}</td>
                      {plans.map((p) => (
                        <td key={p._id} className="p-4 text-center font-mono text-white">
                          {getter(p)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {[
                    ['Members, Memberships & Attendance', () => true],
                    ...allFeatureKeys.map((fk) => [
                      FEATURE_LABELS[fk] || fk,
                      (p) => Array.isArray(p.enabledFeatures) && p.enabledFeatures.includes(fk),
                    ]),
                  ].map(([label, checkFn]) => (
                    <tr key={label} className="border-b border-[#1E1E1E]">
                      <td className="p-4 text-[#C4C4C4]">{label}</td>
                      {plans.map((p) => (
                        <td key={p._id} className="p-4 text-center">
                          {checkFn(p) ? (
                            <Check className="mx-auto h-4 w-4 text-emerald-400" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-[#555]" />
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

      {/* ── SUPPORT / CONTACT ── */}
      <section id="contact" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-[#262626] bg-[#121212] p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#EB3E2E]">
              <HelpCircle className="h-3.5 w-3.5" /> Onboarding &amp; Hardware Support
            </span>
            <h2 className="text-2xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
              Need Help Migrating Members or Connecting eSSL Biometric Devices?
            </h2>
            <p className="text-xs text-[#A5A5A5]">
              Our engineering and onboarding specialists assist with ADMS bridge setup, branch migration, and custom chain deployments.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 text-xs">
            <a
              href="mailto:support@manandmachine.in"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#303030] bg-[#181818] px-4 py-3 font-semibold text-white hover:border-[#EB3E2E]"
            >
              <Mail className="h-4 w-4 text-[#EB3E2E]" /> support@manandmachine.in
            </a>
            <button
              type="button"
              onClick={() => go('/register')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#EB3E2E] px-5 py-3 font-bold uppercase text-white hover:bg-[#d63425] cursor-pointer"
            >
              <span>Start Your Gym</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="border-t border-[#1E1E1E] bg-[#0B0B0B]">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#888]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#EB3E2E]" />
            <span>© {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.name}. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => go('/terms')} className="hover:text-white cursor-pointer">
              Terms of Service
            </button>
            <button type="button" onClick={() => go('/privacy')} className="hover:text-white cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => go('/login')} className="hover:text-white cursor-pointer">
              Customer Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
