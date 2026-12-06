import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MapPin,
  Phone,
  Search,
  User,
} from 'lucide-react';
import BrandLogo from '../components/Brand/BrandLogo.jsx';
import authService from '../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';

const STEPS = [
  { num: 1, label: 'Find Gym' },
  { num: 2, label: 'Eligibility & Branch' },
  { num: 3, label: 'Account Details' },
  { num: 4, label: 'Complete' },
];

export default function RegisterMember({ onNavigate }) {
  const preselectedSlug = (() => {
    const querySlug = new URLSearchParams(window.location.search).get('tenantSlug');
    if (querySlug && querySlug.trim()) return querySlug.trim().toLowerCase();
    const match = window.location.pathname.match(/^\/(?:signup|register|register-member)\/([a-z0-9-]+)\/?$/i);
    return match ? match[1].toLowerCase() : '';
  })();

  const [step, setStep] = useState(1);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [gyms, setGyms] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loadingGyms, setLoadingGyms] = useState(true);
  const [gymError, setGymError] = useState('');

  const [selectedGym, setSelectedGym] = useState(null);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [accountMode, setAccountMode] = useState('NEW'); // 'NEW' | 'ACTIVATE_EXISTING'

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    agreeTerms: false,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const [completionResult, setCompletionResult] = useState(null);

  const go = (path, e) => {
    if (e) e.preventDefault();
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  useEffect(() => {
    if (authService.isAuthenticated() && step < 4 && !completionResult) {
      const target = authService.getDashboardRoute(authService.getUser());
      if (onNavigate) onNavigate(target);
      else window.location.replace(target);
    }
  }, [onNavigate, step, completionResult]);

  // Load gyms dynamically from backend (never auto-selects a default gym or branch unless explicit slug is in URL)
  useEffect(() => {
    let mounted = true;
    setLoadingGyms(true);
    setGymError('');
    const timer = setTimeout(async () => {
      try {
        const res = await authService.getPublicGyms({
          search: preselectedSlug || search,
          page,
          limit: 8,
        });
        if (!mounted) return;
        setGyms(res.gyms);
        setPagination(res.pagination);

        if (preselectedSlug && !selectedGym) {
          const exact = res.gyms.find((g) => g.slug === preselectedSlug);
          if (exact) {
            setSelectedGym(exact);
            setStep(2);
          } else {
            setGymError('The requested gym was not found or is not publicly listed.');
          }
        }
      } catch (err) {
        if (mounted) setGymError(err.message || 'Unable to load gyms right now.');
      } finally {
        if (mounted) setLoadingGyms(false);
      }
    }, search ? 220 : 0);

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [search, page, preselectedSlug]);

  const handleSelectGym = (gym) => {
    setSelectedGym(gym);
    setSelectedBranchId(''); // Never auto-select a branch
    setServerError('');
    setErrors({});
    setAccountMode('NEW');
    setStep(2);
    if (gym?.slug && window.location.pathname !== `/register-member/${gym.slug}`) {
      window.history.replaceState({}, '', `/register-member/${gym.slug}`);
    }
  };

  const validateNewMember = () => {
    const next = {};
    if (!formData.name.trim() || formData.name.trim().length < 2) {
      next.name = 'Full name must be at least 2 characters.';
    }
    if (!formData.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      next.email = 'Please enter a valid email address.';
    }
    const digits = formData.phone.replace(/\D/g, '');
    if (digits.length < 10 || !/^[6-9]\d{9}$/.test(digits.slice(-10))) {
      next.phone = 'Please enter a valid 10-digit Indian mobile number.';
    }
    if (!formData.password || formData.password.length < 8 || !/[a-zA-Z]/.test(formData.password) || !/\d/.test(formData.password)) {
      next.password = 'Password must be at least 8 characters and include a letter and a number.';
    }
    if (formData.password !== formData.confirmPassword) {
      next.confirmPassword = 'Passwords do not match.';
    }
    if (!formData.agreeTerms) {
      next.agreeTerms = 'Please accept the Terms of Service and Privacy Policy.';
    }
    return next;
  };

  const handleSubmitNewMember = async (e) => {
    e.preventDefault();
    setServerError('');
    const v = validateNewMember();
    if (Object.keys(v).length > 0) {
      setErrors(v);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const result = await authService.register({
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        password: formData.password,
        confirmPassword: formData.confirmPassword,
        tenantSlug: selectedGym.slug,
        branchId: selectedBranchId,
      });

      setCompletionResult(result);
      setStep(4);

      if (!result.pendingApproval && result.token) {
        setTimeout(() => {
          go('/client/membership');
        }, 1200);
      }
    } catch (err) {
      if (err.code === 'EXISTING_CLIENT_PROFILE') {
        setAccountMode('ACTIVATE_EXISTING');
        setStep(2);
      }
      setServerError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestExistingActivation = async (e) => {
    e.preventDefault();
    setServerError('');
    const next = {};
    if (!formData.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      next.email = 'Registered email is required.';
    }
    const digits = formData.phone.replace(/\D/g, '').slice(-10);
    if (digits.length < 10) {
      next.phone = 'Registered 10-digit mobile number is required.';
    }
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const res = await authService.requestMemberActivation({
        tenantSlug: selectedGym.slug,
        email: formData.email.trim(),
        phone: formData.phone.trim(),
      });
      setCompletionResult({ existingActivation: true, message: res.message });
      setStep(4);
    } catch (err) {
      setServerError(err.message || 'Unable to verify existing member account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-[#111114] flex flex-col justify-between">
      {/* Header */}
      <header className="border-b border-[#DCE1E8] bg-white">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="/" onClick={(e) => go('/', e)} className="inline-flex items-center">
            <BrandLogo variant="horizontal" theme="light" size="md" />
          </a>

          <div className="flex items-center gap-3">
            <a
              href="/signup"
              onClick={(e) => go('/signup', e)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#111114] px-3 py-2 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              All Signup Options
            </a>
            <a
              href={selectedGym?.slug ? `/login/${selectedGym.slug}` : '/login'}
              onClick={(e) => go(selectedGym?.slug ? `/login/${selectedGym.slug}` : '/login', e)}
              className="inline-flex items-center justify-center rounded-lg border border-[#DCE1E8] bg-white px-4 py-2 text-xs font-semibold text-[#111114] hover:border-[#D62E1F]"
            >
              Sign In
            </a>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 mx-auto w-full max-w-3xl px-4 py-8 sm:py-12 space-y-6">
        {/* Step Indicator */}
        <nav aria-label="Registration steps" className="grid grid-cols-4 gap-2">
          {STEPS.map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <div
                key={s.num}
                className={`rounded-lg border px-3 py-2 text-center text-xs font-semibold ${
                  active
                    ? 'border-[#D62E1F] bg-white text-[#D62E1F]'
                    : done
                      ? 'border-[#047857]/40 bg-emerald-50 text-[#047857]'
                      : 'border-[#DCE1E8] bg-white text-[#596270]'
                }`}
              >
                <span className="hidden sm:inline">{s.num}. </span>
                {s.label}
              </div>
            );
          })}
        </nav>

        <div className="rounded-xl border border-[#DCE1E8] bg-white p-5 sm:p-8 space-y-6">
          {serverError && (
            <div role="alert" className="rounded-lg border border-[#D62E1F]/40 bg-red-50 p-3.5 flex items-start gap-2.5 text-xs text-[#991B1B]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D62E1F]" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          {/* STEP 1: Search & Select Gym */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl font-bold text-[#111114]">Find Your Gym</h1>
                <p className="text-sm text-[#475569] mt-1">
                  Search by gym name or city to check online member registration availability.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="member-gym-search" className="block text-xs font-semibold text-[#334155]">
                  Search gym by name or city
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="member-gym-search"
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Search gym by name or city"
                    placeholder="e.g. Iron Forge, Chennai..."
                    className="w-full rounded-lg border border-[#DCE1E8] bg-white pl-10 pr-4 py-2.5 text-sm text-[#111114] placeholder-[#596270] focus:outline-none focus:border-[#D62E1F]"
                  />
                </div>
              </div>

              {loadingGyms ? (
                <div className="space-y-3 animate-pulse">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-16 rounded-lg border border-[#DCE1E8] bg-[#F8FAFC]" />
                  ))}
                </div>
              ) : gymError ? (
                <div className="rounded-lg border border-[#D62E1F]/30 bg-red-50 p-4 text-xs text-[#991B1B]">
                  {gymError}
                </div>
              ) : gyms.length === 0 ? (
                <div className="rounded-lg border border-[#DCE1E8] bg-[#F8FAFC] p-6 text-center text-sm text-[#475569]">
                  No publicly listed gyms matched your search. Try another gym name or city.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {gyms.map((g) => (
                    <button
                      key={g.slug}
                      type="button"
                      onClick={() => handleSelectGym(g)}
                      className="w-full text-left rounded-lg border border-[#DCE1E8] hover:border-[#D62E1F] bg-white p-4 flex items-center justify-between gap-4 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-[#F4F6F8] border border-[#DCE1E8] flex items-center justify-center shrink-0">
                          <Building2 className="w-4 h-4 text-[#475569]" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-[#111114] truncate">{g.name}</div>
                          <div className="text-xs text-[#596270] truncate">
                            {g.city ? `${g.city}${g.state ? `, ${g.state}` : ''}` : 'GymOS Partner'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          g.onlineRegistrationAvailable
                            ? 'bg-emerald-50 text-[#047857] border border-emerald-200'
                            : 'bg-slate-100 text-[#475569] border border-slate-200'
                        }`}
                      >
                        {g.onlineRegistrationAvailable ? 'Open Online' : 'Reception Only'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-xs text-[#475569]">
                  <span>
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} gyms)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCE1E8] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" /> Prev
                    </button>
                    <button
                      type="button"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCE1E8] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      Next <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Eligibility Verification & Branch Selection */}
          {step === 2 && selectedGym && (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-[#111114]">{selectedGym.name}</h1>
                  <p className="text-sm text-[#475569] mt-0.5">
                    {selectedGym.city ? `${selectedGym.city}${selectedGym.state ? `, ${selectedGym.state}` : ''}` : 'Selected Gym'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGym(null);
                    setSelectedBranchId('');
                    setStep(1);
                    if (window.location.pathname !== '/register-member') {
                      window.history.replaceState({}, '', '/register-member');
                    }
                  }}
                  className="text-xs font-semibold text-[#D62E1F] hover:underline cursor-pointer shrink-0"
                >
                  Change Gym
                </button>
              </div>

              {!selectedGym.onlineRegistrationAvailable ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 space-y-3">
                  <div className="flex items-start gap-2.5 text-sm font-semibold text-amber-900">
                    <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{selectedGym.unavailableMessage || 'Online registration is unavailable for this gym. Please contact your gym reception.'}</span>
                  </div>
                  <p className="text-xs text-amber-800">
                    Memberships and biometric check-in for this gym are managed directly at the gym front desk.
                  </p>
                </div>
              ) : (
                <>
                  {/* Mode Switch: New Member vs Existing Member Activation */}
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#DCE1E8] bg-[#F4F6F8] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMode('NEW');
                        setServerError('');
                      }}
                      className={`rounded-md px-3 py-2 text-xs font-semibold cursor-pointer ${
                        accountMode === 'NEW' ? 'bg-white text-[#111114] border border-[#DCE1E8]' : 'text-[#475569]'
                      }`}
                    >
                      New Member Registration
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMode('ACTIVATE_EXISTING');
                        setServerError('');
                      }}
                      className={`rounded-md px-3 py-2 text-xs font-semibold cursor-pointer ${
                        accountMode === 'ACTIVATE_EXISTING' ? 'bg-white text-[#111114] border border-[#DCE1E8]' : 'text-[#475569]'
                      }`}
                    >
                      Activate Existing Member
                    </button>
                  </div>

                  {accountMode === 'NEW' ? (
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="branch-select" className="block text-xs font-semibold text-[#111114] mb-1.5">
                          Select Gym Branch *
                        </label>
                        <div className="relative">
                          <MapPin className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                          <select
                            id="branch-select"
                            value={selectedBranchId}
                            onChange={(e) => setSelectedBranchId(e.target.value)}
                            className="w-full rounded-lg border border-[#DCE1E8] bg-white pl-10 pr-4 py-2.5 text-sm text-[#111114] focus:outline-none focus:border-[#D62E1F]"
                          >
                            <option value="">-- Choose a branch at {selectedGym.name} --</option>
                            {(selectedGym.branches || []).map((b) => (
                              <option key={b._id || b.id} value={b._id || b.id}>
                                {b.name} {b.city ? `— ${b.city}` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={!selectedBranchId}
                          onClick={() => setStep(3)}
                          className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-[#D62E1F] hover:bg-[#B52115] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40 cursor-pointer"
                        >
                          <span>Continue</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleRequestExistingActivation} className="space-y-4">
                      <p className="text-xs text-[#475569]">
                        Already enrolled at {selectedGym.name}? Verify both your registered email address and mobile number to activate your web portal access without creating a duplicate profile.
                      </p>

                      <div>
                        <label className="block text-xs font-semibold text-[#111114] mb-1">Registered Email *</label>
                        <input
                          type="email"
                          value={formData.email}
                          onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                          placeholder="you@example.com"
                          className="w-full rounded-lg border border-[#DCE1E8] px-3.5 py-2.5 text-sm text-[#111114]"
                        />
                        {errors.email && <p className="text-xs text-[#D62E1F] mt-1">{errors.email}</p>}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#111114] mb-1">Registered Mobile Number *</label>
                        <input
                          type="tel"
                          value={formData.phone}
                          onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                          placeholder="10-digit mobile number"
                          className="w-full rounded-lg border border-[#DCE1E8] px-3.5 py-2.5 text-sm text-[#111114]"
                        />
                        {errors.phone && <p className="text-xs text-[#D62E1F] mt-1">{errors.phone}</p>}
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full min-h-[44px] rounded-lg bg-[#D62E1F] hover:bg-[#B52115] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
                      >
                        {submitting ? 'Verifying...' : 'Verify & Send Activation Link'}
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          )}

          {/* STEP 3: Personal & Login Credentials */}
          {step === 3 && selectedGym && (
            <form onSubmit={handleSubmitNewMember} className="space-y-4" noValidate>
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-xl font-bold text-[#111114]">Your Details</h1>
                  <p className="text-xs text-[#475569] mt-0.5">
                    Joining <strong>{selectedGym.name}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-semibold text-[#475569] hover:text-[#111114] cursor-pointer"
                >
                  Back
                </button>
              </div>

              <div>
                <label htmlFor="member-name" className="block text-xs font-semibold text-[#111114] mb-1">Full Name *</label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="member-name"
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Enter your full name"
                    className="w-full rounded-lg border border-[#DCE1E8] pl-10 pr-3.5 py-2.5 text-sm text-[#111114]"
                  />
                </div>
                {errors.name && <p className="text-xs text-[#D62E1F] mt-1">{errors.name}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="member-email" className="block text-xs font-semibold text-[#111114] mb-1">Email Address *</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="member-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                      placeholder="you@example.com"
                      className="w-full rounded-lg border border-[#DCE1E8] pl-10 pr-3.5 py-2.5 text-sm text-[#111114]"
                    />
                  </div>
                  {errors.email && <p className="text-xs text-[#D62E1F] mt-1">{errors.email}</p>}
                </div>

                <div>
                  <label htmlFor="member-phone" className="block text-xs font-semibold text-[#111114] mb-1">Mobile Number *</label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="member-phone"
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="9876543210"
                      className="w-full rounded-lg border border-[#DCE1E8] pl-10 pr-3.5 py-2.5 text-sm text-[#111114]"
                    />
                  </div>
                  {errors.phone && <p className="text-xs text-[#D62E1F] mt-1">{errors.phone}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="member-password" className="block text-xs font-semibold text-[#111114] mb-1">Password *</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="member-password"
                      type={showPassword ? 'text' : 'password'}
                      value={formData.password}
                      onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))}
                      placeholder="Min 8 chars, letter + number"
                      className="w-full rounded-lg border border-[#DCE1E8] pl-10 pr-10 py-2.5 text-sm text-[#111114]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#596270] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.password && <p className="text-xs text-[#D62E1F] mt-1">{errors.password}</p>}
                </div>

                <div>
                  <label htmlFor="member-confirm" className="block text-xs font-semibold text-[#111114] mb-1">Confirm Password *</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#596270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="member-confirm"
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={formData.confirmPassword}
                      onChange={(e) => setFormData((p) => ({ ...p, confirmPassword: e.target.value }))}
                      placeholder="Repeat password"
                      className="w-full rounded-lg border border-[#DCE1E8] pl-10 pr-10 py-2.5 text-sm text-[#111114]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((s) => !s)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#596270] cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.confirmPassword && <p className="text-xs text-[#D62E1F] mt-1">{errors.confirmPassword}</p>}
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#475569] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formData.agreeTerms}
                  onChange={(e) => setFormData((p) => ({ ...p, agreeTerms: e.target.checked }))}
                  className="mt-0.5 w-4 h-4"
                />
                <span>
                  I agree to the{' '}
                  <a href="/terms" onClick={(e) => go('/terms', e)} className="text-[#111114] underline">Terms of Service</a>{' '}
                  and{' '}
                  <a href="/privacy" onClick={(e) => go('/privacy', e)} className="text-[#111114] underline">Privacy Policy</a>.
                </span>
              </label>
              {errors.agreeTerms && <p className="text-xs text-[#D62E1F]">{errors.agreeTerms}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#D62E1F] hover:bg-[#B52115] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                <span>{submitting ? 'Creating Account...' : 'Complete Member Registration'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* STEP 4: Completion */}
          {step === 4 && completionResult && (
            <div className="py-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 text-[#047857] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold text-[#111114]">
                {completionResult.existingActivation
                  ? 'Member Verification Sent'
                  : completionResult.pendingApproval
                    ? 'Registration Pending Approval'
                    : 'Welcome to ' + (selectedGym?.name || DEFAULT_SAAS_BRAND.appName)}
              </h2>
              <p className="text-sm text-[#475569] max-w-md mx-auto">
                {completionResult.message ||
                  'Your member account is ready. Redirecting you to membership onboarding...'}
              </p>
              <div className="flex justify-center gap-3 pt-2">
                {!completionResult.pendingApproval && !completionResult.existingActivation && (
                  <button
                    type="button"
                    onClick={() => go('/client/membership')}
                    className="rounded-lg bg-[#D62E1F] px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    Go to Membership Onboarding
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => go(selectedGym?.slug ? `/login/${selectedGym.slug}` : '/login')}
                  className="rounded-lg border border-[#DCE1E8] bg-white px-5 py-2.5 text-sm font-semibold text-[#111114] cursor-pointer"
                >
                  Go to Sign In
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="border-t border-[#DCE1E8] bg-white py-4 px-4 text-center text-xs text-[#596270]">
        © {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.legalEntityName}. All rights reserved.
      </footer>
    </div>
  );
}
