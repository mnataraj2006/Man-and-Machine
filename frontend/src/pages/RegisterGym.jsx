import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Dumbbell,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import authService from '../services/auth.js';
import saasBillingService from '../services/saasBillingService.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';

const DRAFT_KEY = 'mm_gym_reg_draft_v1';

const STEP_TITLES = [
  { num: 1, key: 'plan', label: 'Select Plan' },
  { num: 2, key: 'business', label: 'Gym & Location' },
  { num: 3, key: 'owner', label: 'Owner & Branch' },
  { num: 4, key: 'review', label: 'Review & Pay' },
];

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

const createIdempotencyKey = () =>
  `reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const STEP_PATHS = {
  1: '/register/plan',
  2: '/register/business',
  3: '/register/owner',
  4: '/register/review',
  5: '/register/success',
};

const stepFromPath = (path) => {
  if (!path) return null;
  if (path === '/register/plan') return 1;
  if (path === '/register/business') return 2;
  if (path === '/register/owner') return 3;
  if (path === '/register/review' || path === '/register/payment') return 4;
  if (path === '/register/success') return 5;
  return null;
};

export default function RegisterGym({ currentPath, onNavigate }) {
  const params = new URLSearchParams(window.location.search);
  const initialPlanId = params.get('planId') || '';
  const initialInterval = (params.get('interval') || 'MONTHLY').toUpperCase();

  const loadDraft = () => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const draft = loadDraft();

  const pathStep = stepFromPath(currentPath || window.location.pathname);
  const [step, setStep] = useState(
    pathStep && pathStep <= 4 ? pathStep : draft?.step && draft.step <= 4 ? draft.step : initialPlanId ? 2 : 1
  );
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId || draft?.selectedPlanId || '');
  const [billingInterval, setBillingInterval] = useState(
    ['MONTHLY', 'QUARTERLY', 'ANNUAL'].includes(initialInterval)
      ? initialInterval
      : draft?.billingInterval || 'MONTHLY'
  );
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  const [gym, setGym] = useState(
    draft?.gym || {
      name: '',
      legalName: '',
      gymType: 'Fitness & Strength',
      email: '',
      phone: '',
      website: '',
      gstin: '',
      country: 'India',
      state: '',
      district: '',
      city: '',
      area: '',
      address: '',
      addressLine2: '',
      postalCode: '',
      landmark: '',
    }
  );

  const [owner, setOwner] = useState({
    name: draft?.owner?.name || '',
    email: draft?.owner?.email || '',
    phone: draft?.owner?.phone || '',
    password: '',
    confirmPassword: '',
  });

  const [branch, setBranch] = useState(
    draft?.branch || {
      name: 'Main Branch',
      address: '',
      phone: '',
      openingHours: 'Mon-Sat: 5:30 AM - 9:30 PM | Sun: 6:00 AM - 12:00 PM',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    }
  );

  const [idempotencyKey, setIdempotencyKey] = useState(() => draft?.idempotencyKey || createIdempotencyKey());
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  // Payment & Success state
  const [pendingOrder, setPendingOrder] = useState(null);
  const [activationResult, setActivationResult] = useState(null);

  const go = (path) => {
    if (onNavigate) onNavigate(path);
    else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const goToStep = (nextStep) => {
    setStep(nextStep);
    const targetPath = STEP_PATHS[nextStep];
    if (targetPath && (currentPath || window.location.pathname) !== targetPath) {
      go(targetPath);
    }
  };

  useEffect(() => {
    const s = stepFromPath(currentPath);
    if (s && s <= 4 && s !== step) {
      setStep(s);
    }
  }, [currentPath]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          step,
          selectedPlanId,
          billingInterval,
          gym,
          owner: { name: owner.name, email: owner.email, phone: owner.phone },
          branch,
          idempotencyKey,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [step, selectedPlanId, billingInterval, gym, owner.name, owner.email, owner.phone, branch, idempotencyKey]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoadingPlans(true);
      try {
        const res = await saasBillingService.getPublicPlans();
        const list = Array.isArray(res.plans) ? res.plans : [];
        if (!mounted) return;
        setPlans(list);
        if (!selectedPlanId && list.length > 0) {
          const preferred = list.find((p) => p.code === 'PROFESSIONAL') || list[0];
          setSelectedPlanId(preferred._id);
        }
      } catch (err) {
        if (mounted) setServerError(err.message || 'Unable to load subscription plans.');
      } finally {
        if (mounted) setLoadingPlans(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const refreshQuote = useCallback(async (planId, intv) => {
    if (!planId) return;
    setQuoteLoading(true);
    try {
      const q = await saasBillingService.getRegistrationQuote({ planId, billingInterval: intv });
      setQuote(q);
    } catch (err) {
      setServerError(err.message || 'Unable to calculate subscription quote.');
    } finally {
      setQuoteLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedPlanId) {
      refreshQuote(selectedPlanId, billingInterval);
    }
  }, [selectedPlanId, billingInterval, refreshQuote]);

  const validateStep2 = () => {
    const e = {};
    if (!gym.name.trim() || gym.name.trim().length < 2) e.gymName = 'Gym / business name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gym.email.trim())) e.gymEmail = 'Valid gym email is required.';
    const digits = gym.phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) e.gymPhone = 'Valid gym phone number is required.';
    if (!gym.country.trim()) e.country = 'Country is required.';
    if (!gym.state.trim()) e.state = 'State is required.';
    if (!gym.city.trim()) e.city = 'City is required.';
    if (!gym.address.trim() || gym.address.trim().length < 4) e.address = 'Street address is required.';
    return e;
  };

  const validateStep3 = () => {
    const e = {};
    if (!owner.name.trim() || owner.name.trim().length < 2) e.ownerName = 'Owner full name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email.trim())) e.ownerEmail = 'Valid owner email is required.';
    const digits = owner.phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) e.ownerPhone = 'Valid owner mobile number is required.';
    if (!owner.password || owner.password.length < 8 || !/[a-zA-Z]/.test(owner.password) || !/[0-9]/.test(owner.password)) {
      e.password = 'Password must be 8+ characters with at least 1 letter and 1 number.';
    }
    if (owner.password !== owner.confirmPassword) e.confirmPassword = 'Passwords do not match.';
    if (!branch.name.trim() || branch.name.trim().length < 2) e.branchName = 'Initial branch name is required.';
    return e;
  };

  const handleNext = () => {
    setServerError('');
    setErrors({});
    if (step === 1) {
      if (!selectedPlanId) {
        setServerError('Please select a subscription plan.');
        return;
      }
      goToStep(2);
    } else if (step === 2) {
      const e = validateStep2();
      if (Object.keys(e).length > 0) {
        setErrors(e);
        return;
      }
      setBranch((b) => ({
        ...b,
        address: b.address || gym.address,
        phone: b.phone || gym.phone,
      }));
      setOwner((o) => ({
        ...o,
        email: o.email || gym.email,
        phone: o.phone || gym.phone,
      }));
      goToStep(3);
    } else if (step === 3) {
      const e = validateStep3();
      if (Object.keys(e).length > 0) {
        setErrors(e);
        return;
      }
      goToStep(4);
    }
  };

  const handlePaymentSuccess = (res) => {
    sessionStorage.removeItem(DRAFT_KEY);
    setActivationResult(res);
    setPendingOrder(null);
    goToStep(5);
  };

  const handleInitiatePayment = async () => {
    setServerError('');
    setBusy(true);
    try {
      const initRes = await saasBillingService.initiatePublicRegistration({
        planId: selectedPlanId,
        billingInterval,
        idempotencyKey,
        gym,
        owner,
        branch,
      });

      if (initRes.alreadyCompleted) {
        handlePaymentSuccess(initRes);
        return;
      }

      if (initRes.order?.provider === 'RAZORPAY' && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: initRes.order.publicKeyId,
          amount: initRes.order.amountPaise,
          currency: initRes.order.currency,
          name: 'Man & Machine SaaS',
          description: `${initRes.plan?.name || 'Gym Plan'} (${billingInterval})`,
          order_id: initRes.order.orderId,
          prefill: {
            name: owner.name,
            email: owner.email,
            contact: owner.phone,
          },
          handler: async (rzpResp) => {
            try {
              setBusy(true);
              const verified = await saasBillingService.verifyPublicRegistrationPayment({
                orderId: rzpResp.razorpay_order_id,
                paymentId: rzpResp.razorpay_payment_id,
                signature: rzpResp.razorpay_signature,
              });
              handlePaymentSuccess(verified);
            } catch (err) {
              setServerError(err.message || 'Payment verification failed.');
            } finally {
              setBusy(false);
            }
          },
          modal: {
            ondismiss: async () => {
              await saasBillingService.cancelPublicRegistrationPayment({
                orderId: initRes.order.orderId,
                status: 'CANCELLED',
              });
              setIdempotencyKey(createIdempotencyKey());
              setServerError('Payment was cancelled. You can retry whenever ready.');
            },
          },
        });
        rzp.open();
      } else {
        setPendingOrder(initRes);
      }
    } catch (err) {
      setServerError(err.message || 'Failed to initiate payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxComplete = async () => {
    if (!pendingOrder?.order?.orderId) return;
    setServerError('');
    setBusy(true);
    try {
      const verified = await saasBillingService.completeSandboxRegistration({
        orderId: pendingOrder.order.orderId,
      });
      handlePaymentSuccess(verified);
    } catch (err) {
      setServerError(err.message || 'Payment completion failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxCancel = async () => {
    if (!pendingOrder?.order?.orderId) return;
    setBusy(true);
    try {
      await saasBillingService.cancelPublicRegistrationPayment({
        orderId: pendingOrder.order.orderId,
        status: 'CANCELLED',
      });
      setPendingOrder(null);
      setIdempotencyKey(createIdempotencyKey());
      setServerError('Payment cancelled. No gym account was created.');
    } finally {
      setBusy(false);
    }
  };

  const handleContinueToGym = () => {
    if (activationResult?.token && activationResult?.user) {
      authService.setSession({ token: activationResult.token, user: activationResult.user });
      go('/admin/onboarding');
    } else {
      go('/login');
    }
  };

  const activePlan = quote?.plan || plans.find((p) => p._id === selectedPlanId) || null;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F5] flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-[#202027] bg-[#111114]">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <button
            type="button"
            onClick={() => go('/')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#EB3E2E]/40 bg-[#D62E1F]/15 text-[#F24B3D]">
              <Dumbbell className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold uppercase tracking-tight text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
                {DEFAULT_SAAS_BRAND.appName}
              </div>
              <div className="text-[11px] uppercase tracking-widest text-[#F24B3D]">Gym Registration</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => go('/login')}
            className="text-xs font-semibold text-[#C2C5CC] hover:text-white cursor-pointer"
          >
            Existing Customer? <span className="text-[#F24B3D] font-bold">Sign In</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        {/* Progress Stepper */}
        {step <= 4 && (
          <div className="mb-8">
            <div className="flex items-center justify-between text-xs mb-3">
              <span className="font-mono text-[#F24B3D] font-semibold uppercase">Step {step} of 4</span>
              <span className="text-[#C2C5CC]">{STEP_TITLES[step - 1]?.label}</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {STEP_TITLES.map((s) => (
                <div
                  key={s.key}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    step === s.num
                      ? 'border-[#F24B3D] bg-[#D62E1F]/15 text-white'
                      : step > s.num
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-[#2A2A32] bg-[#16161A] text-[#9CA0A8]'
                  }`}
                >
                  <span className="font-mono mr-1.5">{s.num}.</span>
                  <span className="hidden sm:inline">{s.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {serverError && (
          <div className="mb-6 flex items-center gap-2 rounded-xl border border-[#EB3E2E]/40 bg-[#D62E1F]/10 px-4 py-3 text-xs text-[#FF6B5B]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{serverError}</span>
          </div>
        )}

        {/* STEP 1: SELECT PLAN */}
        {step === 1 && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
                  Choose Your Subscription Plan
                </h1>
                <p className="text-xs text-[#9CA0A8] mt-1">
                  Your plan determines member limits, branch capacity, and unlocked modules.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-[#2A2A32] bg-[#16161A] p-1 text-xs">
                {['MONTHLY', 'QUARTERLY', 'ANNUAL'].map((intv) => (
                  <button
                    key={intv}
                    type="button"
                    onClick={() => setBillingInterval(intv)}
                    className={`rounded-lg px-3.5 py-1.5 font-bold uppercase cursor-pointer ${
                      billingInterval === intv ? 'bg-[#D62E1F] text-white' : 'text-[#9CA0A8]'
                    }`}
                  >
                    {intv}
                  </button>
                ))}
              </div>
            </div>

            {loadingPlans ? (
              <div className="p-8 text-center text-xs text-[#9CA0A8]">Loading live SaaS plans...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {plans.map((p) => {
                  const isSelected = p._id === selectedPlanId;
                  const price =
                    billingInterval === 'ANNUAL'
                      ? p.pricing?.annual
                      : billingInterval === 'QUARTERLY'
                      ? p.pricing?.quarterly
                      : p.pricing?.monthly;
                  return (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setSelectedPlanId(p._id)}
                      className={`text-left rounded-2xl border p-5 flex flex-col justify-between gap-4 cursor-pointer transition ${
                        isSelected
                          ? 'border-[#EB3E2E] bg-[#D62E1F]/10'
                          : 'border-[#2A2A32] bg-[#111114] hover:border-[#444]'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-bold uppercase text-white">{p.name}</span>
                          {isSelected && <CheckCircle2 className="h-5 w-5 text-[#F24B3D]" />}
                        </div>
                        <div className="text-2xl font-bold font-mono text-white">
                          {p.pricing?.currency || 'INR'} {Number(price || 0).toLocaleString('en-IN')}
                          <span className="text-xs font-normal text-[#9CA0A8]"> / {billingInterval.toLowerCase()}</span>
                        </div>
                        <p className="text-xs text-[#A5A5A5]">{p.description}</p>
                        <ul className="space-y-1 pt-2 border-t border-[#202027] text-[11px] text-[#CFCFCF]">
                          <li>Branches: {p.limits?.maxBranches < 0 ? 'Unlimited' : p.limits?.maxBranches}</li>
                          <li>Members: {p.limits?.maxActiveMembers < 0 ? 'Unlimited' : p.limits?.maxActiveMembers}</li>
                          <li>Biometric Devices: {p.limits?.maxBiometricDevices < 0 ? 'Unlimited' : p.limits?.maxBiometricDevices}</li>
                        </ul>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {quote && (
              <div className="rounded-2xl border border-[#2A2A32] bg-[#16161A] p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <span className="text-[#9CA0A8] uppercase text-[11px] block">Server-Calculated Total</span>
                  <span className="text-base font-bold font-mono text-white">
                    {quote.pricing.currency} {quote.pricing.totalAmount.toLocaleString('en-IN')}
                  </span>
                  {quote.pricing.taxAmount > 0 && (
                    <span className="ml-2 text-[#9CA0A8]">
                      (Includes {quote.pricing.taxRate}% GST: {quote.pricing.currency} {quote.pricing.taxAmount})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={quoteLoading || !selectedPlanId}
                  onClick={handleNext}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#D62E1F] px-6 py-3 text-xs font-bold uppercase text-white hover:bg-[#BD2417] cursor-pointer"
                >
                  <span>Continue to Gym Details</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: GYM & LOCATION DETAILS */}
        {step === 2 && (
          <div className="rounded-2xl border border-[#2A2A32] bg-[#111114] p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
                Gym &amp; Location Details
              </h2>
              <p className="text-xs text-[#9CA0A8] mt-1">
                Used to configure your tenant workspace, invoices, and regional defaults.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Gym / Business Name *</label>
                <input
                  value={gym.name}
                  onChange={(e) => setGym((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Iron Peak Fitness"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.gymName && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.gymName}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Legal Entity Name (Optional)</label>
                <input
                  value={gym.legalName}
                  onChange={(e) => setGym((p) => ({ ...p, legalName: e.target.value }))}
                  placeholder="e.g. Iron Peak Fitness Pvt Ltd"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Business Email *</label>
                <input
                  type="email"
                  value={gym.email}
                  onChange={(e) => setGym((p) => ({ ...p, email: e.target.value }))}
                  placeholder="contact@yourgym.com"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.gymEmail && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.gymEmail}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Business Phone *</label>
                <input
                  value={gym.phone}
                  onChange={(e) => setGym((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.gymPhone && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.gymPhone}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Gym Category</label>
                <select
                  value={gym.gymType}
                  onChange={(e) => setGym((p) => ({ ...p, gymType: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                >
                  <option value="Fitness & Strength">Fitness &amp; Strength</option>
                  <option value="CrossFit & Functional">CrossFit &amp; Functional</option>
                  <option value="Martial Arts & Boxing">Martial Arts &amp; Boxing</option>
                  <option value="Multi-Sport Club">Multi-Sport Club</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">GSTIN (Optional)</label>
                <input
                  value={gym.gstin}
                  onChange={(e) => setGym((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                  placeholder="33AABCU9603R1ZM"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Country *</label>
                <input
                  value={gym.country}
                  onChange={(e) => setGym((p) => ({ ...p, country: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.country && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.country}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">State *</label>
                <input
                  value={gym.state}
                  onChange={(e) => setGym((p) => ({ ...p, state: e.target.value }))}
                  placeholder="Tamil Nadu"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.state && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.state}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">City / Town *</label>
                <input
                  value={gym.city}
                  onChange={(e) => setGym((p) => ({ ...p, city: e.target.value }))}
                  placeholder="Chennai"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.city && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.city}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">PIN / Postal Code</label>
                <input
                  value={gym.postalCode}
                  onChange={(e) => setGym((p) => ({ ...p, postalCode: e.target.value }))}
                  placeholder="600001"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Street Address *</label>
                <input
                  value={gym.address}
                  onChange={(e) => setGym((p) => ({ ...p, address: e.target.value }))}
                  placeholder="123 Anna Salai, Teynampet"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.address && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.address}</p>}
              </div>
            </div>

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] px-4 py-2.5 text-xs font-semibold text-[#C8C8C8] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Change Plan
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 rounded-xl bg-[#D62E1F] px-6 py-2.5 text-xs font-bold uppercase text-white cursor-pointer"
              >
                <span>Owner &amp; Branch</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: OWNER ACCOUNT & FIRST BRANCH */}
        {step === 3 && (
          <div className="rounded-2xl border border-[#2A2A32] bg-[#111114] p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
                Owner Account &amp; First Branch
              </h2>
              <p className="text-xs text-[#9CA0A8] mt-1">
                Creates your primary Admin login and initializes your first gym branch.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Owner Full Name *</label>
                <input
                  value={owner.name}
                  onChange={(e) => setOwner((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Karthik Raja"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.ownerName && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.ownerName}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Owner Email (Login ID) *</label>
                <input
                  type="email"
                  value={owner.email}
                  onChange={(e) => setOwner((p) => ({ ...p, email: e.target.value }))}
                  placeholder="owner@yourgym.com"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.ownerEmail && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.ownerEmail}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Owner Mobile *</label>
                <input
                  value={owner.phone}
                  onChange={(e) => setOwner((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.ownerPhone && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.ownerPhone}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Initial Branch Name *</label>
                <input
                  value={branch.name}
                  onChange={(e) => setBranch((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Main Branch"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.branchName && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.branchName}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Password *</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={owner.password}
                    onChange={(e) => setOwner((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Min 8 chars, letter + number"
                    className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 pr-10 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA0A8]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.password}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Confirm Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={owner.confirmPassword}
                  onChange={(e) => setOwner((p) => ({ ...p, confirmPassword: e.target.value }))}
                  placeholder="Re-enter password"
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
                {errors.confirmPassword && <p className="text-[11px] text-[#F24B3D] mt-1">{errors.confirmPassword}</p>}
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Operating Hours</label>
                <input
                  value={branch.openingHours}
                  onChange={(e) => setBranch((p) => ({ ...p, openingHours: e.target.value }))}
                  className="w-full rounded-xl border border-[#2A2A32] bg-[#16161A] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="block font-semibold uppercase text-[#C2C5CC] mb-1">Currency &amp; Timezone</label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={branch.currency}
                    onChange={(e) => setBranch((p) => ({ ...p, currency: e.target.value }))}
                    className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2.5 text-sm text-white"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                  <select
                    value={branch.timezone}
                    onChange={(e) => setBranch((p) => ({ ...p, timezone: e.target.value }))}
                    className="rounded-xl border border-[#2A2A32] bg-[#16161A] px-3 py-2.5 text-sm text-white"
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A32] px-4 py-2.5 text-xs font-semibold text-[#C8C8C8] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 rounded-xl bg-[#D62E1F] px-6 py-2.5 text-xs font-bold uppercase text-white cursor-pointer"
              >
                <span>Review &amp; Pay</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: REVIEW & PAYMENT */}
        {step === 4 && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="rounded-2xl border border-[#2A2A32] bg-[#111114] p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-[#F24B3D]">Gym &amp; Location</span>
                  <button type="button" onClick={() => setStep(2)} className="text-[#9CA0A8] hover:text-white inline-flex items-center gap-1 cursor-pointer">
                    <Edit3 className="h-3 w-3" /> Edit
                  </button>
                </div>
                <div className="font-semibold text-white text-sm">{gym.name}</div>
                <div className="text-[#A5A5A5]">{gym.address}, {gym.city}, {gym.state}, {gym.country}</div>
                <div className="text-[#A5A5A5]">{gym.email} • {gym.phone}</div>
              </div>

              <div className="rounded-2xl border border-[#2A2A32] bg-[#111114] p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-[#F24B3D]">Owner &amp; Branch</span>
                  <button type="button" onClick={() => setStep(3)} className="text-[#9CA0A8] hover:text-white inline-flex items-center gap-1 cursor-pointer">
                    <Edit3 className="h-3 w-3" /> Edit
                  </button>
                </div>
                <div className="font-semibold text-white text-sm">{owner.name}</div>
                <div className="text-[#A5A5A5]">{owner.email} • {owner.phone}</div>
                <div className="text-[#D4D4D4] pt-1 border-t border-[#222]">
                  Initial Branch: <strong>{branch.name}</strong> ({branch.currency})
                </div>
              </div>

              <div className="rounded-2xl border border-[#EB3E2E]/40 bg-[#16161A] p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-[#F24B3D]">Subscription Plan</span>
                  <button type="button" onClick={() => setStep(1)} className="text-[#9CA0A8] hover:text-white inline-flex items-center gap-1 cursor-pointer">
                    <Edit3 className="h-3 w-3" /> Change
                  </button>
                </div>
                <div className="font-semibold text-white text-sm">{activePlan?.name} ({billingInterval})</div>
                <div className="text-xl font-bold font-mono text-white">
                  {quote?.pricing?.currency || 'INR'} {(quote?.pricing?.totalAmount ?? 0).toLocaleString('en-IN')}
                </div>
                {quote?.pricing?.taxAmount > 0 && (
                  <div className="text-[11px] text-[#9CA0A8]">
                    Base: {quote.pricing.baseAmount} + GST ({quote.pricing.taxRate}%): {quote.pricing.taxAmount}
                  </div>
                )}
                <div className="text-[11px] text-[#A5A5A5] pt-1">
                  Features: {(activePlan?.enabledFeatures || []).map((f) => FEATURE_LABELS[f] || f).join(', ') || 'Core Essentials'}
                </div>
              </div>
            </div>

            {!pendingOrder ? (
              <div className="rounded-2xl border border-[#2A2A32] bg-[#111114] p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs text-[#A5A5A5]">
                  Your gym tenant and owner account are activated only after server-side payment verification.
                </div>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="rounded-xl border border-[#2A2A32] px-4 py-3 text-xs font-semibold text-[#C8C8C8] cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleInitiatePayment}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#D62E1F] px-6 py-3 text-xs font-bold uppercase text-white hover:bg-[#BD2417] disabled:opacity-50 cursor-pointer"
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>{busy ? 'Creating Payment Order...' : 'Proceed to Payment'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-amber-500/40 bg-[#16161A] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-mono uppercase text-amber-400">
                      {pendingOrder.order?.provider} Checkout Session
                    </span>
                    <h3 className="text-base font-bold text-white">
                      Order {pendingOrder.order?.orderId} — {pendingOrder.pricing?.currency}{' '}
                      {pendingOrder.pricing?.totalAmount?.toLocaleString('en-IN')}
                    </h3>
                  </div>
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-[11px] font-mono text-amber-300">
                    PENDING PAYMENT
                  </span>
                </div>
                <p className="text-xs text-[#A5A5A5]">
                  Registration Reference: <strong className="font-mono text-white">{pendingOrder.registrationRef}</strong>.
                  Complete payment below to verify and activate your gym workspace.
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSandboxComplete}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold uppercase text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-4 w-4" />
                    <span>{busy ? 'Verifying & Provisioning...' : 'Complete Payment & Activate Gym'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSandboxCancel}
                    className="rounded-xl border border-[#343434] px-4 py-2.5 text-xs font-semibold text-[#C2C5CC] hover:text-white cursor-pointer"
                  >
                    Cancel Payment
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 5: REGISTRATION SUCCESS */}
        {step === 5 && activationResult && (
          <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-500/40 bg-[#111114] p-8 text-center space-y-6">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold uppercase text-white" style={{ fontFamily: "'Oswald', sans-serif" }}>
                Your Gym Has Been Registered Successfully
              </h1>
              <p className="text-xs text-[#A5A5A5]">
                Payment verified and your isolated gym workspace, owner account, and subscription are now active.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left text-xs">
              <div className="rounded-xl bg-[#16161A] p-3.5">
                <span className="text-[#9CA0A8] block uppercase text-[11px]">Gym Name</span>
                <strong className="text-white">{activationResult.tenant?.name}</strong>
              </div>
              <div className="rounded-xl bg-[#16161A] p-3.5">
                <span className="text-[#9CA0A8] block uppercase text-[11px]">Subscription Plan</span>
                <strong className="text-white">
                  {activationResult.subscription?.planId?.name || activePlan?.name} ({activationResult.subscription?.status || 'ACTIVE'})
                </strong>
              </div>
              <div className="rounded-xl bg-[#16161A] p-3.5">
                <span className="text-[#9CA0A8] block uppercase text-[11px]">Owner Email</span>
                <strong className="text-white">{activationResult.user?.email}</strong>
              </div>
              <div className="rounded-xl bg-[#16161A] p-3.5">
                <span className="text-[#9CA0A8] block uppercase text-[11px]">Registration Reference</span>
                <strong className="font-mono text-white">{activationResult.registrationRef}</strong>
              </div>
            </div>

            <button
              type="button"
              onClick={handleContinueToGym}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#D62E1F] px-8 py-3.5 text-xs font-bold uppercase text-white hover:bg-[#BD2417] cursor-pointer"
            >
              <span>Continue to Your Gym</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
