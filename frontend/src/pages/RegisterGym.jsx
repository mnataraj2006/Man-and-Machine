import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import authService from '../services/auth.js';
import saasBillingService from '../services/saasBillingService.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';
import RegistrationLayout from '../components/Registration/RegistrationLayout.jsx';
import RegistrationStepper from '../components/Registration/RegistrationStepper.jsx';
import SubscriptionSummary from '../components/Registration/SubscriptionSummary.jsx';
import PlanSelectionStep from '../components/Registration/PlanSelectionStep.jsx';
import GymLocationStep from '../components/Registration/GymLocationStep.jsx';
import OwnerBranchStep from '../components/Registration/OwnerBranchStep.jsx';
import ReviewPayStep from '../components/Registration/ReviewPayStep.jsx';
import RegistrationSuccessStep from '../components/Registration/RegistrationSuccessStep.jsx';
import {
  createDefaultOperatingSchedule,
  formatScheduleSummary,
} from '../components/Registration/registrationConstants.js';

const DRAFT_KEY = 'mm_gym_reg_draft_v1';

const STEP_PATHS = {
  1: '/register-gym/plan',
  2: '/register-gym/business',
  3: '/register-gym/owner',
  4: '/register-gym/review',
  5: '/register-gym/success',
};

const stepFromPath = (path) => {
  if (!path) return null;
  if (path === '/register-gym/plan' || path === '/register/plan') return 1;
  if (path === '/register-gym/business' || path === '/register/business') return 2;
  if (path === '/register-gym/owner' || path === '/register/owner') return 3;
  if (
    path === '/register-gym/review' ||
    path === '/register/review' ||
    path === '/register/payment'
  ) {
    return 4;
  }
  if (path === '/register-gym/success' || path === '/register/success') return 5;
  return null;
};

const createIdempotencyKey = () =>
  `reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

export default function RegisterGym({ currentPath, onNavigate }) {
  const params = new URLSearchParams(window.location.search);
  const initialPlanId = params.get('planId') || '';
  const initialPlanCode = (params.get('plan') || '').trim().toUpperCase();
  const initialInterval = (params.get('interval') || 'MONTHLY').toUpperCase();
  const hasUrlPlanSelection = Boolean(initialPlanId || initialPlanCode);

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
    pathStep && pathStep <= 4
      ? pathStep
      : hasUrlPlanSelection
        ? 2
        : draft?.step && draft.step <= 4
          ? draft.step
          : 1
  );

  const [plans, setPlans] = useState([]);
  const [featureCatalog, setFeatureCatalog] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState('');

  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId || draft?.selectedPlanId || '');
  const [billingInterval, setBillingInterval] = useState(
    ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'].includes(initialInterval)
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
      gstin: '',
      country: 'India',
      state: '',
      city: '',
      address: '',
      postalCode: '',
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
      useGymAddress: true,
      address: '',
      phone: '',
      operatingSchedule: createDefaultOperatingSchedule(),
      openingHours: 'Mon-Sat: 5:30 AM - 9:30 PM | Sun: 6:00 AM - 12:00 PM',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    }
  );

  const [idempotencyKey, setIdempotencyKey] = useState(() => draft?.idempotencyKey || createIdempotencyKey());
  const [serverError, setServerError] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingOrder, setPendingOrder] = useState(null);
  const [activationResult, setActivationResult] = useState(null);
  const [sandboxAccessKey, setSandboxAccessKey] = useState('');
  const [couponCode, setCouponCode] = useState(draft?.appliedCouponCode || '');
  const [appliedCouponCode, setAppliedCouponCode] = useState(draft?.appliedCouponCode || '');
  const [couponError, setCouponError] = useState('');

  const go = useCallback(
    (path) => {
      if (onNavigate) onNavigate(path);
    },
    [onNavigate]
  );

  const goToStep = (nextStep) => {
    setServerError('');
    setStep(nextStep);
    const targetPath = STEP_PATHS[nextStep];
    if (targetPath && (currentPath || window.location.pathname) !== targetPath) {
      go(targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Persist non-sensitive draft (never store plaintext password)
  useEffect(() => {
    if (step >= 5) return;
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
          appliedCouponCode,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [step, selectedPlanId, billingInterval, gym, owner.name, owner.email, owner.phone, branch, idempotencyKey, appliedCouponCode]);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError('');
    try {
      const res = await saasBillingService.getPublicPlans();
      const list = Array.isArray(res?.plans) ? res.plans : [];
      setPlans(list);
      setFeatureCatalog(Array.isArray(res?.featureCatalog) ? res.featureCatalog : []);
      if (list.length > 0) {
        if (initialPlanCode) {
          const matched = list.find((p) => String(p.code || '').toUpperCase() === initialPlanCode);
          if (matched) {
            setSelectedPlanId(matched._id);
            return;
          }
        }
        if (!selectedPlanId) {
          setSelectedPlanId(list[0]._id);
        }
      }
    } catch (err) {
      setPlansError(err.message || 'Unable to load subscription plans.');
    } finally {
      setLoadingPlans(false);
    }
  }, [selectedPlanId, initialPlanCode]);

  useEffect(() => {
    if (authService.isAuthenticated() && step < 5 && !activationResult) {
      go(authService.getDashboardRoute(authService.getUser()));
    }
  }, [go, step, activationResult]);

  // Synchronize step with browser navigation and prevent skipping required steps
  useEffect(() => {
    const activePath = currentPath || window.location.pathname;
    const urlStep = stepFromPath(activePath);
    if (!urlStep) return;

    const isGymValid = Boolean(
      gym.name?.trim().length >= 2 &&
        gym.email?.trim() &&
        gym.phone?.trim() &&
        gym.country?.trim() &&
        gym.state?.trim() &&
        gym.city?.trim() &&
        gym.address?.trim().length >= 4
    );
    const isOwnerValid = Boolean(
      owner.name?.trim().length >= 2 &&
        owner.email?.trim() &&
        owner.phone?.trim() &&
        owner.password?.length >= 8 &&
        owner.password === owner.confirmPassword &&
        branch.name?.trim()
    );

    if (urlStep === 5 && !activationResult) {
      go(STEP_PATHS[1]);
      setStep(1);
      return;
    }
    if (urlStep === 4 && (!selectedPlanId || !isGymValid || !isOwnerValid)) {
      if (!selectedPlanId && !loadingPlans) {
        go(STEP_PATHS[1]);
        setStep(1);
      } else if (!isGymValid) {
        go(STEP_PATHS[2]);
        setStep(2);
      } else if (!isOwnerValid) {
        if (owner.name && owner.email && !owner.password) {
          setServerError('For security, please re-enter your password before completing registration.');
        }
        go(STEP_PATHS[3]);
        setStep(3);
      }
      return;
    }
    if (urlStep === 3 && (!selectedPlanId || !isGymValid)) {
      if (!selectedPlanId && !loadingPlans) {
        go(STEP_PATHS[1]);
        setStep(1);
      } else if (!isGymValid) {
        go(STEP_PATHS[2]);
        setStep(2);
      }
      return;
    }
    if (urlStep === 2 && !selectedPlanId && !loadingPlans) {
      go(STEP_PATHS[1]);
      setStep(1);
      return;
    }

    if (urlStep !== step) {
      setStep(urlStep);
    }
  }, [currentPath, selectedPlanId, loadingPlans, gym, owner, branch, activationResult, step, go]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const refreshQuote = useCallback(async (planId, intv, codeOverride = null) => {
    if (!planId) return;
    setQuoteLoading(true);
    const activeCode = codeOverride !== null ? codeOverride : appliedCouponCode;
    try {
      const q = await saasBillingService.getRegistrationQuote({
        planId,
        billingInterval: intv,
        ...(activeCode ? { couponCode: activeCode } : {}),
      });
      setQuote(q);
      setCouponError('');
      return true;
    } catch (err) {
      if (activeCode && codeOverride !== null) {
        setCouponError(err.message || 'Invalid coupon code.');
        return false;
      }
      setServerError(err.message || 'Unable to calculate subscription quote.');
      return false;
    } finally {
      setQuoteLoading(false);
    }
  }, [appliedCouponCode]);

  const handleApplyCoupon = async () => {
    const clean = couponCode.trim().toUpperCase();
    if (!clean || !selectedPlanId) return;
    const ok = await refreshQuote(selectedPlanId, billingInterval, clean);
    if (ok) {
      setAppliedCouponCode(clean);
      setCouponError('');
    }
  };

  const handleRemoveCoupon = async () => {
    setCouponCode('');
    setAppliedCouponCode('');
    setCouponError('');
    if (selectedPlanId) {
      await refreshQuote(selectedPlanId, billingInterval, '');
    }
  };

  useEffect(() => {
    if (selectedPlanId) {
      refreshQuote(selectedPlanId, billingInterval);
    }
  }, [selectedPlanId, billingInterval, refreshQuote]);

  const handlePaymentSuccess = (res) => {
    sessionStorage.removeItem(DRAFT_KEY);
    setActivationResult(res);
    setPendingOrder(null);
    setPaymentStatus('');
    goToStep(5);
  };

  const handleInitiatePayment = async () => {
    setServerError('');
    setPaymentStatus('Preparing payment...');
    setBusy(true);
    try {
      const preparedBranch = {
        ...branch,
        address: branch.useGymAddress !== false ? gym.address : branch.address || gym.address,
        phone: branch.phone || gym.phone,
        openingHours: formatScheduleSummary(branch.operatingSchedule),
      };

      const initRes = await saasBillingService.initiatePublicRegistration({
        planId: selectedPlanId,
        billingInterval,
        idempotencyKey,
        gym,
        owner,
        branch: preparedBranch,
        ...(appliedCouponCode ? { couponCode: appliedCouponCode } : {}),
        ...(sandboxAccessKey.trim() ? { sandboxAccessKey: sandboxAccessKey.trim() } : {}),
      });

      if (initRes.alreadyCompleted || (initRes.token && initRes.user)) {
        handlePaymentSuccess(initRes);
        return;
      }

      if (initRes.order?.provider === 'RAZORPAY' && window.Razorpay) {
        setPaymentStatus('Payment in progress...');
        const rzp = new window.Razorpay({
          key: initRes.order.publicKeyId,
          amount: initRes.order.amountPaise,
          currency: initRes.order.currency,
          name: `${DEFAULT_SAAS_BRAND.appName} SaaS`,
          description: `${initRes.plan?.name || 'Gym Plan'} (${billingInterval})`,
          order_id: initRes.order.orderId,
          prefill: { name: owner.name, email: owner.email, contact: owner.phone },
          handler: async (rzpResp) => {
            try {
              setBusy(true);
              setPaymentStatus('Verifying payment...');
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
              setPaymentStatus('');
              setServerError('Payment was cancelled. You can retry whenever you are ready.');
            },
          },
        });
        rzp.open();
      } else {
        setPaymentStatus('Checkout session created — complete payment below');
        setPendingOrder(initRes);
      }
    } catch (err) {
      setPaymentStatus('');
      setServerError(err.message || 'Failed to initiate payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxComplete = async (overrideKey) => {
    if (!pendingOrder?.order?.orderId || busy) return;
    setServerError('');
    setPaymentStatus('Verifying sandbox payment...');
    setBusy(true);
    try {
      const keyToUse = typeof overrideKey === 'string' ? overrideKey : sandboxAccessKey;
      const verified = await saasBillingService.completeSandboxRegistration({
        orderId: pendingOrder.order.orderId,
        ...(keyToUse?.trim() ? { sandboxAccessKey: keyToUse.trim() } : {}),
      });
      handlePaymentSuccess(verified);
    } catch (err) {
      setPaymentStatus('');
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
      setPaymentStatus('');
      setIdempotencyKey(createIdempotencyKey());
      setServerError('Payment cancelled. No gym account was created.');
    } finally {
      setBusy(false);
    }
  };

  const handleContinueSession = (targetRoute) => {
    if (activationResult?.token && activationResult?.user) {
      authService.setSession({ token: activationResult.token, user: activationResult.user });
      go(targetRoute);
    } else {
      go('/login');
    }
  };

  const activePlan = quote?.plan || plans.find((p) => p._id === selectedPlanId) || null;

  return (
    <RegistrationLayout
      onNavigate={go}
      showSidebar={step >= 1 && step <= 3}
      stepper={
        step <= 4 ? (
          <RegistrationStepper currentStep={step} onStepClick={(s) => goToStep(s)} />
        ) : null
      }
      sidebar={
        step <= 3 ? (
          <SubscriptionSummary
            plan={activePlan}
            billingInterval={billingInterval}
            quote={quote}
            quoteLoading={quoteLoading}
            couponCode={couponCode}
            appliedCouponCode={appliedCouponCode}
            couponError={couponError}
            onCouponCodeChange={setCouponCode}
            onApplyCoupon={handleApplyCoupon}
            onRemoveCoupon={handleRemoveCoupon}
          />
        ) : null
      }
    >
      {serverError && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-2.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-[13px] text-[#B42318]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      {step === 1 && (
        <PlanSelectionStep
          plans={plans}
          featureCatalog={featureCatalog}
          loadingPlans={loadingPlans}
          plansError={plansError}
          onRetryPlans={loadPlans}
          selectedPlanId={selectedPlanId}
          onSelectPlan={setSelectedPlanId}
          billingInterval={billingInterval}
          onSelectInterval={setBillingInterval}
          onContinue={() => goToStep(2)}
        />
      )}

      {step === 2 && (
        <GymLocationStep
          gym={gym}
          onChangeGym={setGym}
          onCountryDefaults={(meta) =>
            setBranch((b) => ({ ...b, currency: meta.currency, timezone: meta.timezone }))
          }
          onBack={() => goToStep(1)}
          onContinue={() => goToStep(3)}
        />
      )}

      {step === 3 && (
        <OwnerBranchStep
          gym={gym}
          owner={owner}
          onChangeOwner={setOwner}
          branch={branch}
          onChangeBranch={setBranch}
          onBack={() => goToStep(2)}
          onContinue={() => goToStep(4)}
        />
      )}

      {step === 4 && (
        <ReviewPayStep
          plan={activePlan}
          billingInterval={billingInterval}
          quote={quote}
          gym={gym}
          owner={owner}
          branch={branch}
          pendingOrder={pendingOrder}
          paymentStatus={paymentStatus}
          busy={busy}
          onEditStep={(s) => goToStep(s)}
          onBack={() => goToStep(3)}
          onInitiatePayment={handleInitiatePayment}
          onSandboxComplete={handleSandboxComplete}
          onCancelPayment={handleSandboxCancel}
          sandboxAccessKey={sandboxAccessKey}
          onChangeSandboxAccessKey={setSandboxAccessKey}
          onNavigate={go}
        />
      )}

      {step === 5 && activationResult && (
        <RegistrationSuccessStep
          activationResult={activationResult}
          activePlan={activePlan}
          branchName={branch.name}
          onGoToDashboard={() => handleContinueSession(authService.getDashboardRoute(activationResult?.user))}
          onGoToSetup={() => handleContinueSession('/admin/onboarding')}
        />
      )}
    </RegistrationLayout>
  );
}
