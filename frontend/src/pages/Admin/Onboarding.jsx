import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, SkipForward, ArrowRight, ExternalLink, Sparkles, Building2, Cpu } from 'lucide-react';
import authService from '../../services/auth.js';
import saasBillingService from '../../services/saasBillingService.js';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export default function Onboarding({ onNavigate }) {
  const [status, setStatus] = useState(null);
  const [hasBiometricEntitlement, setHasBiometricEntitlement] = useState(false);
  const [activeStep, setActiveStep] = useState('firstBranch');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const [gymForm, setGymForm] = useState({ name: '', contactEmail: '', contactPhone: '', city: '', state: '', country: 'India', address: '' });
  const [branchForm, setBranchForm] = useState({ name: '', city: '', code: '', address: '', phone: '' });
  const [hoursText, setHoursText] = useState('Mon-Sat: 5:30 AM - 10:00 PM | Sun: 6:00 AM - 12:00 PM');
  const [planForm, setPlanForm] = useState({ name: 'Monthly Standard', durationDays: 30, price: 1500, description: 'Full gym floor access' });
  const [payForm, setPayForm] = useState({ gstEnabled: false, gstRate: 18, prefix: 'MM' });
  const [notifForm, setNotifForm] = useState({ smsEnabled: false, emailEnabled: true, ownerPhone: '', ownerEmail: '' });

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/admin/onboarding`, {
        headers: { Authorization: `Bearer ${authService.getToken()}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to load onboarding status.');
      setStatus(data);
      if (data.tenant) {
        setGymForm({
          name: data.tenant.name || '',
          contactEmail: data.tenant.contactEmail || '',
          contactPhone: data.tenant.contactPhone || '',
          city: data.tenant.city || '',
          state: data.tenant.state || '',
          country: data.tenant.country || 'India',
          address: data.tenant.address || '',
        });
        setBranchForm((p) => ({
          ...p,
          name: p.name || `${data.tenant.name} Main`,
          city: p.city || data.tenant.city || '',
          code: p.code || (data.tenant.city || 'MAIN').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase(),
        }));
      }
      const nextPending = data.steps?.find((s) => s.status === 'PENDING');
      if (nextPending) setActiveStep(nextPending.key);
      if (data.isCompleted) {
        authService.getMe().catch(() => {});
      }
      saasBillingService.getOverview().then((ov) => {
        const feats = ov?.entitlements?.features || [];
        setHasBiometricEntitlement(feats.includes('BIOMETRIC_INTEGRATION'));
      }).catch(() => {});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  const saveStep = async (stepKey, payload) => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`${BASE_URL}/admin/onboarding/step/${stepKey}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authService.getToken()}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Unable to save step.');
      setStatus(data);
      setMessage(payload?.skip ? 'Step skipped. You can complete it anytime.' : 'Step saved successfully.');
      const nextPending = data.steps?.find((s) => s.status === 'PENDING');
      if (nextPending) setActiveStep(nextPending.key);
      if (data.isCompleted) {
        authService.getMe().catch(() => {});
      }
      saasBillingService.getOverview().then((ov) => {
        const feats = ov?.entitlements?.features || [];
        setHasBiometricEntitlement(feats.includes('BIOMETRIC_INTEGRATION'));
      }).catch(() => {});
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-[#A0A0A0]">Loading gym onboarding checklist...</div>;
  }

  const signupUrl = status?.tenant?.slug ? `${window.location.origin}/signup/${status.tenant.slug}` : '';

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="bg-[var(--bg-card)] border border-[#2B2B2B] rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-[var(--accent-primary)] font-semibold">
              <Sparkles className="w-4 h-4" />
              <span>Gym Setup & Onboarding</span>
            </div>
            <h1 className="text-2xl font-bold text-[var(--text-primary)] mt-1">{status?.tenant?.name || 'Your Gym'}</h1>
            <p className="text-xs text-[#A5A5A5] mt-1">
              {status?.isReadyToOperate
                ? 'Your gym is ready to operate! Optional steps can be completed anytime.'
                : 'Complete your gym details and first branch to start onboarding members.'}
            </p>
          </div>
          <div className="text-right">
            <div className="text-3xl font-bold text-[var(--text-primary)]">{status?.completionPercentage ?? 0}%</div>
            <span
              className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                status?.isReadyToOperate ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
              }`}
            >
              {status?.isReadyToOperate ? 'Ready to Operate' : 'Setup in Progress'}
            </span>
          </div>
        </div>

        <div className="w-full h-2.5 bg-[#101010] rounded-full overflow-hidden mt-4 border border-[#2A2A2A]">
          <div
            className="h-full bg-[var(--accent-solid)] transition-all duration-300"
            style={{ width: `${status?.completionPercentage ?? 0}%` }}
          />
        </div>

        {signupUrl && (
          <div className="mt-4 p-3 rounded-xl bg-[var(--bg-secondary)] border border-[#2A2A2A] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#A5A5A5]">
              Member Signup Link: <code className="text-[var(--text-primary)] font-mono">{signupUrl}</code>
            </span>
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/dashboard')}
              className="text-[var(--accent-primary)] hover:underline font-medium flex items-center gap-1 cursor-pointer"
            >
              <span>Go to Dashboard</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3 rounded-xl bg-[var(--accent-solid)]/10 border border-[#F24B3D]/30 text-xs text-[var(--accent-primary)]">{error}</div>}
      {message && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400">{message}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-2">
          {(status?.steps || []).map((s) => {
            const isSelected = activeStep === s.key;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setActiveStep(s.key)}
                className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--accent-solid)]/10 border-[#F24B3D] text-white'
                    : 'bg-[var(--bg-card)] border-[#2A2A2A] text-[#C8C8C8] hover:border-[#444]'
                }`}
              >
                <div className="flex items-center gap-3">
                  {s.status === 'COMPLETED' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : s.status === 'SKIPPED' ? (
                    <SkipForward className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-[#666] shrink-0" />
                  )}
                  <div>
                    <div className="text-xs font-semibold">
                      Step {s.step}: {s.title}
                    </div>
                    <div className="text-[11px] text-[#888]">{s.optional ? 'Optional' : 'Required'} • {s.status}</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[#2B2B2B] rounded-lg p-6 space-y-4">
          {activeStep === 'gymDetails' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold flex items-center gap-2"><Building2 className="w-4 h-4 text-[var(--accent-primary)]" /> Step 1: Gym Details</h2>
              <input value={gymForm.name} onChange={(e) => setGymForm((p) => ({ ...p, name: e.target.value }))} placeholder="Gym Name" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={gymForm.contactEmail} onChange={(e) => setGymForm((p) => ({ ...p, contactEmail: e.target.value }))} placeholder="Contact Email" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input value={gymForm.contactPhone} onChange={(e) => setGymForm((p) => ({ ...p, contactPhone: e.target.value }))} placeholder="Contact Phone" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input value={gymForm.country} onChange={(e) => setGymForm((p) => ({ ...p, country: e.target.value }))} placeholder="Country" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input value={gymForm.state} onChange={(e) => setGymForm((p) => ({ ...p, state: e.target.value }))} placeholder="State" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input value={gymForm.city} onChange={(e) => setGymForm((p) => ({ ...p, city: e.target.value }))} placeholder="City" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              </div>
              <button disabled={saving} onClick={() => saveStep('gymDetails', gymForm)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer">
                <span>Save Gym Details</span><ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeStep === 'firstBranch' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Step 2: Create First Branch</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input value={branchForm.name} onChange={(e) => setBranchForm((p) => ({ ...p, name: e.target.value }))} placeholder="Branch Name" className="sm:col-span-2 w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input value={branchForm.code} onChange={(e) => setBranchForm((p) => ({ ...p, code: e.target.value }))} placeholder="Code (e.g. CHN)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={branchForm.city} onChange={(e) => setBranchForm((p) => ({ ...p, city: e.target.value }))} placeholder="Branch City" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input value={branchForm.phone} onChange={(e) => setBranchForm((p) => ({ ...p, phone: e.target.value }))} placeholder="Branch Phone" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              </div>
              <input value={branchForm.address} onChange={(e) => setBranchForm((p) => ({ ...p, address: e.target.value }))} placeholder="Branch Address" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <button disabled={saving} onClick={() => saveStep('firstBranch', branchForm)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer">
                <span>Save First Branch</span><ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeStep === 'businessHours' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Step 3: Configure Business Hours</h2>
              <input value={hoursText} onChange={(e) => setHoursText(e.target.value)} placeholder="e.g. Mon-Sat: 5:30 AM - 10:00 PM" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <div className="flex gap-3">
                <button disabled={saving} onClick={() => saveStep('businessHours', { openingHours: hoursText })} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Hours</button>
                <button disabled={saving} onClick={() => saveStep('businessHours', { skip: true })} className="px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] text-[#CCC] text-sm cursor-pointer">Skip for now</button>
              </div>
            </div>
          )}

          {activeStep === 'membershipPlans' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Step 4: Configure Membership Plan</h2>
              <input value={planForm.name} onChange={(e) => setPlanForm((p) => ({ ...p, name: e.target.value }))} placeholder="Plan Name" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              <div className="grid grid-cols-2 gap-3">
                <input type="number" value={planForm.durationDays} onChange={(e) => setPlanForm((p) => ({ ...p, durationDays: e.target.value }))} placeholder="Duration (days)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input type="number" value={planForm.price} onChange={(e) => setPlanForm((p) => ({ ...p, price: e.target.value }))} placeholder="Price" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              </div>
              <div className="flex gap-3">
                <button disabled={saving} onClick={() => saveStep('membershipPlans', planForm)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Create Plan</button>
                <button disabled={saving} onClick={() => saveStep('membershipPlans', { skip: true })} className="px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] text-[#CCC] text-sm cursor-pointer">Skip for now</button>
              </div>
            </div>
          )}

          {activeStep === 'paymentPreferences' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Step 5: Payment Preferences</h2>
              <div className="grid grid-cols-2 gap-3">
                <input value={payForm.prefix} onChange={(e) => setPayForm((p) => ({ ...p, prefix: e.target.value }))} placeholder="Invoice Prefix (e.g. MM)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
                <input type="number" value={payForm.gstRate} onChange={(e) => setPayForm((p) => ({ ...p, gstRate: e.target.value }))} placeholder="GST Rate %" className="w-full px-3.5 py-2.5 rounded-xl bg-[#111] border border-[var(--border-primary)] text-sm" />
              </div>
              <label className="flex items-center gap-2 text-xs text-[#CCC]">
                <input type="checkbox" checked={payForm.gstEnabled} onChange={(e) => setPayForm((p) => ({ ...p, gstEnabled: e.target.checked }))} />
                Enable GST tax calculation on invoices
              </label>
              <div className="flex gap-3">
                <button disabled={saving} onClick={() => saveStep('paymentPreferences', payForm)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Preferences</button>
                <button disabled={saving} onClick={() => saveStep('paymentPreferences', { skip: true })} className="px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] text-[#CCC] text-sm cursor-pointer">Skip for now</button>
              </div>
            </div>
          )}

          {activeStep === 'notifications' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Step 6: Notifications</h2>
              <label className="flex items-center gap-2 text-xs text-[#CCC]">
                <input type="checkbox" checked={notifForm.emailEnabled} onChange={(e) => setNotifForm((p) => ({ ...p, emailEnabled: e.target.checked }))} />
                Enable automated Email alerts
              </label>
              <label className="flex items-center gap-2 text-xs text-[#CCC]">
                <input type="checkbox" checked={notifForm.smsEnabled} onChange={(e) => setNotifForm((p) => ({ ...p, smsEnabled: e.target.checked }))} />
                Enable automated SMS alerts
              </label>
              <div className="flex gap-3">
                <button disabled={saving} onClick={() => saveStep('notifications', notifForm)} className="px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] text-white text-sm font-semibold cursor-pointer">Save Notifications</button>
                <button disabled={saving} onClick={() => saveStep('notifications', { skip: true })} className="px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] text-[#CCC] text-sm cursor-pointer">Skip for now</button>
              </div>
            </div>
          )}

          {activeStep === 'completed' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Step 7: Complete Onboarding</h2>
              <p className="text-xs text-[#A5A5A5]">Confirm your gym workspace is ready for daily operations.</p>
              <button disabled={saving} onClick={() => saveStep('completed', {})} className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer">
                Mark Onboarding Complete
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="bg-[var(--bg-card)] border border-[#2B2B2B] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Are you switching from another gym management software?</h3>
          <p className="text-xs text-[#A5A5A5] mt-0.5">
            Import existing members, memberships, payments, attendance, and biometric device users without losing existing enrollments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate?.('/admin/migration')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer"
        >
          <span>Open Migration Center</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {hasBiometricEntitlement && (
        <div className="bg-[var(--bg-card)] border border-[#2B2B2B] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Cpu className="w-5 h-5 text-[var(--accent-primary)] mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Install &amp; Pair GymOS Connect (Optional)</h3>
              <p className="text-xs text-[#A5A5A5] mt-0.5">
                Your subscription includes Biometric Integration. Download GymOS Connect and pair your biometric terminals when you are ready.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate?.('/admin/biometric')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-solid)] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BD2417] cursor-pointer"
          >
            <span>Set up GymOS Connect</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
