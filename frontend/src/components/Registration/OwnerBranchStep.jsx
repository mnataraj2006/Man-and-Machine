import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import {
  EMAIL_REGEX,
  createDefaultOperatingSchedule,
  evaluatePassword,
  getCountryMeta,
} from './registrationConstants.js';

export default function OwnerBranchStep({
  gym,
  owner,
  onChangeOwner,
  branch,
  onChangeBranch,
  onBack,
  onContinue,
}) {
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [useBusinessContact, setUseBusinessContact] = useState(false);
  const [useGymAddress, setUseGymAddress] = useState(branch.useGymAddress !== false);
  const [showRegional, setShowRegional] = useState(false);
  const [showHours, setShowHours] = useState(false);

  const countryMeta = getCountryMeta(gym.country);
  const pwdEval = evaluatePassword(owner.password);
  const schedule = Array.isArray(branch.operatingSchedule) && branch.operatingSchedule.length === 7
    ? branch.operatingSchedule
    : createDefaultOperatingSchedule();

  const markTouched = (field) => setTouched((t) => ({ ...t, [field]: true }));

  const handleToggleBusinessContact = (checked) => {
    setUseBusinessContact(checked);
    if (checked) {
      onChangeOwner({
        ...owner,
        email: gym.email || owner.email,
        phone: gym.phone || owner.phone,
      });
    }
  };

  const handleToggleGymAddress = (checked) => {
    setUseGymAddress(checked);
    onChangeBranch({
      ...branch,
      useGymAddress: checked,
      address: checked ? gym.address : branch.address,
    });
  };

  const updateDay = (idx, patch) => {
    const next = schedule.map((d, i) => (i === idx ? { ...d, ...patch } : d));
    onChangeBranch({ ...branch, operatingSchedule: next });
  };

  const addPeriod = (idx) => {
    const next = schedule.map((d, i) =>
      i === idx ? { ...d, periods: [...(d.periods || []), { open: '16:00', close: '21:30' }] } : d
    );
    onChangeBranch({ ...branch, operatingSchedule: next });
  };

  const removePeriod = (dayIdx, pIdx) => {
    const next = schedule.map((d, i) =>
      i === dayIdx ? { ...d, periods: d.periods.filter((_, j) => j !== pIdx) } : d
    );
    onChangeBranch({ ...branch, operatingSchedule: next });
  };

  const copyMondayToAll = () => {
    const mon = schedule[0];
    const next = schedule.map((d, i) =>
      i === 0 ? d : { ...d, closed: mon.closed, is24Hours: mon.is24Hours, periods: mon.periods.map((p) => ({ ...p })) }
    );
    onChangeBranch({ ...branch, operatingSchedule: next });
  };

  const validate = () => {
    const errs = {};
    if (!owner.name || owner.name.trim().length < 2) errs.ownerName = 'Enter the owner full name (at least 2 characters).';
    if (!owner.email || !EMAIL_REGEX.test(owner.email.trim())) errs.ownerEmail = 'Enter a valid owner email address.';
    const digits = String(owner.phone || '').replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) errs.ownerPhone = 'Enter a valid mobile number.';
    if (!pwdEval.valid) errs.password = 'Password must be at least 8 characters and include at least one letter and one number.';
    if (!owner.confirmPassword || owner.password !== owner.confirmPassword) errs.confirmPassword = 'Passwords do not match.';
    if (!branch.name || branch.name.trim().length < 2) errs.branchName = 'Enter a name for your first branch.';
    if (!useGymAddress && (!branch.address || branch.address.trim().length < 4)) {
      errs.branchAddress = 'Enter the branch street address.';
    }
    return errs;
  };

  const errors = validate();
  const showError = (field) => (touched[field] || submitted) && errors[field];

  const handleSubmit = (e) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length === 0) {
      onContinue();
    }
  };

  const inputClass = (field) =>
    `w-full h-11 rounded-md border px-3.5 text-[15px] text-[#101828] bg-white placeholder:text-[#98A2B3] transition-colors focus:outline-none focus:ring-2 ${
      showError(field)
        ? 'border-[#B42318] focus:ring-[#B42318]/20'
        : 'border-[#D0D5DD] focus:border-[#D92D20] focus:ring-[#D92D20]/15'
    }`;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <div>
        <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-[#101828]">
          Set up your owner account
        </h1>
        <p className="mt-1.5 text-[15px] text-[#475467]">
          Create the primary administrator account for managing your gym.
        </p>
      </div>

      {/* Section A: Owner information */}
      <section className="rounded-lg border border-[#E4E7EC] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-semibold text-[#101828]">Owner information</h2>
          <label className="inline-flex items-center gap-2 text-[13px] text-[#475467] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useBusinessContact}
              onChange={(e) => handleToggleBusinessContact(e.target.checked)}
              className="h-4 w-4 rounded border-[#D0D5DD] text-[#D92D20] focus:ring-[#D92D20]"
            />
            <span>Use the business contact details entered earlier</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="owner-name" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Owner full name <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="owner-name"
              type="text"
              autoComplete="name"
              value={owner.name}
              onChange={(e) => onChangeOwner({ ...owner, name: e.target.value })}
              onBlur={() => markTouched('ownerName')}
              placeholder="e.g. Rajesh Kumar"
              className={inputClass('ownerName')}
            />
            {showError('ownerName') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.ownerName}</p>}
          </div>

          <div>
            <label htmlFor="owner-email" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Owner email <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="owner-email"
              type="email"
              autoComplete="username"
              value={owner.email}
              onChange={(e) => {
                if (useBusinessContact) setUseBusinessContact(false);
                onChangeOwner({ ...owner, email: e.target.value });
              }}
              onBlur={() => markTouched('ownerEmail')}
              placeholder="owner@yourgym.com"
              className={inputClass('ownerEmail')}
            />
            {showError('ownerEmail') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.ownerEmail}</p>}
          </div>

          <div>
            <label htmlFor="owner-phone" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Owner mobile number <span className="text-[#D92D20]">*</span>
            </label>
            <div className="flex">
              <span className="inline-flex items-center rounded-l-md border border-r-0 border-[#D0D5DD] bg-[#F8F9FB] px-3 text-[14px] font-medium text-[#475467]">
                {countryMeta.dialCode}
              </span>
              <input
                id="owner-phone"
                type="tel"
                autoComplete="tel-national"
                value={owner.phone}
                onChange={(e) => {
                  if (useBusinessContact) setUseBusinessContact(false);
                  onChangeOwner({ ...owner, phone: e.target.value });
                }}
                onBlur={() => markTouched('ownerPhone')}
                placeholder="9876543210"
                className={`${inputClass('ownerPhone')} rounded-l-none`}
              />
            </div>
            {showError('ownerPhone') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.ownerPhone}</p>}
          </div>
        </div>
      </section>

      {/* Section B: Account security */}
      <section className="rounded-lg border border-[#E4E7EC] bg-white p-6 space-y-5">
        <h2 className="text-[18px] font-semibold text-[#101828]">Account security</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="owner-password" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Password <span className="text-[#D92D20]">*</span>
            </label>
            <div className="relative">
              <input
                id="owner-password"
                type={showPwd ? 'text' : 'password'}
                autoComplete="new-password"
                value={owner.password}
                onChange={(e) => onChangeOwner({ ...owner, password: e.target.value })}
                onBlur={() => markTouched('password')}
                placeholder="At least 8 characters"
                className={`${inputClass('password')} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828]"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {showError('password') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.password}</p>}
          </div>

          <div>
            <label htmlFor="owner-confirm-password" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Confirm password <span className="text-[#D92D20]">*</span>
            </label>
            <div className="relative">
              <input
                id="owner-confirm-password"
                type={showConfirmPwd ? 'text' : 'password'}
                autoComplete="new-password"
                value={owner.confirmPassword}
                onChange={(e) => onChangeOwner({ ...owner, confirmPassword: e.target.value })}
                onBlur={() => markTouched('confirmPassword')}
                placeholder="Re-enter password"
                className={`${inputClass('confirmPassword')} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPwd((v) => !v)}
                aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828]"
              >
                {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {showError('confirmPassword') ? (
              <p className="mt-1 text-[12px] text-[#B42318]">{errors.confirmPassword}</p>
            ) : owner.confirmPassword && owner.password === owner.confirmPassword ? (
              <p className="mt-1 text-[12px] text-[#15803D]">Passwords match</p>
            ) : null}
          </div>
        </div>

        {/* Password strength & policy */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2">
            <div className="flex flex-1 gap-1.5">
              {[1, 2, 3, 4].map((lvl) => (
                <div
                  key={lvl}
                  className={`h-1.5 flex-1 rounded-full ${
                    !owner.password
                      ? 'bg-[#E4E7EC]'
                      : !pwdEval.valid && lvl === 1
                        ? 'bg-[#B42318]'
                        : pwdEval.valid && pwdEval.score >= lvl
                          ? 'bg-[#15803D]'
                          : 'bg-[#E4E7EC]'
                  }`}
                />
              ))}
            </div>
            {pwdEval.label && (
              <span className={`text-[12px] font-medium ${pwdEval.valid ? 'text-[#15803D]' : 'text-[#B42318]'}`}>
                {pwdEval.label}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-[#667085]">
            <span className={pwdEval.checks.minLength ? 'text-[#15803D]' : ''}>
              <Check className="inline h-3.5 w-3.5 mr-1" />8+ characters
            </span>
            <span className={pwdEval.checks.hasLetter ? 'text-[#15803D]' : ''}>
              <Check className="inline h-3.5 w-3.5 mr-1" />At least 1 letter
            </span>
            <span className={pwdEval.checks.hasNumber ? 'text-[#15803D]' : ''}>
              <Check className="inline h-3.5 w-3.5 mr-1" />At least 1 number
            </span>
          </div>
        </div>
      </section>

      {/* Section C: First branch */}
      <section className="rounded-lg border border-[#E4E7EC] bg-white p-6 space-y-5">
        <h2 className="text-[18px] font-semibold text-[#101828]">First branch</h2>

        <div className="space-y-4">
          <div>
            <label htmlFor="branch-name" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Branch name <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="branch-name"
              type="text"
              value={branch.name}
              onChange={(e) => onChangeBranch({ ...branch, name: e.target.value })}
              onBlur={() => markTouched('branchName')}
              placeholder="e.g. Main Branch"
              className={inputClass('branchName')}
            />
            {showError('branchName') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.branchName}</p>}
          </div>

          <label className="inline-flex items-center gap-2 text-[13px] text-[#475467] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useGymAddress}
              onChange={(e) => handleToggleGymAddress(e.target.checked)}
              className="h-4 w-4 rounded border-[#D0D5DD] text-[#D92D20] focus:ring-[#D92D20]"
            />
            <span>Use the gym&apos;s registered address for this branch</span>
          </label>

          {!useGymAddress && (
            <div>
              <label htmlFor="branch-address" className="block text-[13px] font-medium text-[#344054] mb-1.5">
                Branch street address <span className="text-[#D92D20]">*</span>
              </label>
              <input
                id="branch-address"
                type="text"
                value={branch.address || ''}
                onChange={(e) => onChangeBranch({ ...branch, address: e.target.value })}
                onBlur={() => markTouched('branchAddress')}
                placeholder="Branch street address"
                className={inputClass('branchAddress')}
              />
              {showError('branchAddress') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.branchAddress}</p>}
            </div>
          )}

          {/* Section D: Regional preferences (compact + expandable) */}
          <div className="border-t border-[#E4E7EC] pt-4">
            <button
              type="button"
              onClick={() => setShowRegional((v) => !v)}
              aria-expanded={showRegional}
              className="flex w-full items-center justify-between text-[13px] font-medium text-[#344054]"
            >
              <span>Regional preferences ({branch.currency || countryMeta.currency} · {branch.timezone || countryMeta.timezone})</span>
              {showRegional ? <ChevronUp className="h-4 w-4 text-[#667085]" /> : <ChevronDown className="h-4 w-4 text-[#667085]" />}
            </button>
            {showRegional && (
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="branch-currency" className="block text-[13px] font-medium text-[#344054] mb-1.5">
                    Currency
                  </label>
                  <select
                    id="branch-currency"
                    value={branch.currency || countryMeta.currency}
                    onChange={(e) => onChangeBranch({ ...branch, currency: e.target.value })}
                    className={inputClass('currency')}
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="branch-timezone" className="block text-[13px] font-medium text-[#344054] mb-1.5">
                    Timezone
                  </label>
                  <select
                    id="branch-timezone"
                    value={branch.timezone || countryMeta.timezone}
                    onChange={(e) => onChangeBranch({ ...branch, timezone: e.target.value })}
                    className={inputClass('timezone')}
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                    <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                    <option value="Europe/London">Europe/London (GMT/BST)</option>
                    <option value="America/New_York">America/New_York (EST/EDT)</option>
                    <option value="Australia/Sydney">Australia/Sydney (AEST)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Section E: Optional Structured Operating Hours */}
          <div className="border-t border-[#E4E7EC] pt-4">
            <button
              type="button"
              onClick={() => setShowHours((v) => !v)}
              aria-expanded={showHours}
              className="flex w-full items-center justify-between text-[13px] font-medium text-[#344054]"
            >
              <span>Operating hours <span className="font-normal text-[#667085]">(optional — can be configured later)</span></span>
              {showHours ? <ChevronUp className="h-4 w-4 text-[#667085]" /> : <ChevronDown className="h-4 w-4 text-[#667085]" />}
            </button>

            {showHours && (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-[#667085]">Supports overnight hours, 24-hour mode, and split shifts.</span>
                  <button
                    type="button"
                    onClick={copyMondayToAll}
                    className="text-[12px] font-medium text-[#D92D20] hover:underline"
                  >
                    Copy Monday to all days
                  </button>
                </div>
                <div className="divide-y divide-[#E4E7EC] rounded-md border border-[#E4E7EC]">
                  {schedule.map((d, idx) => (
                    <div key={d.day} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px]">
                      <div className="w-28 font-medium text-[#101828]">{d.day}</div>
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-1.5 text-[#475467]">
                          <input
                            type="checkbox"
                            checked={d.closed}
                            onChange={(e) => updateDay(idx, { closed: e.target.checked, is24Hours: false })}
                            className="h-4 w-4 rounded border-[#D0D5DD] text-[#D92D20]"
                          />
                          Closed
                        </label>
                        {!d.closed && (
                          <label className="inline-flex items-center gap-1.5 text-[#475467]">
                            <input
                              type="checkbox"
                              checked={d.is24Hours}
                              onChange={(e) => updateDay(idx, { is24Hours: e.target.checked })}
                              className="h-4 w-4 rounded border-[#D0D5DD] text-[#D92D20]"
                            />
                            24 hours
                          </label>
                        )}
                      </div>
                      {!d.closed && !d.is24Hours && (
                        <div className="flex-1 space-y-2">
                          {(d.periods || []).map((p, pIdx) => (
                            <div key={pIdx} className="flex items-center gap-2">
                              <input
                                type="time"
                                value={p.open}
                                onChange={(e) => {
                                  const nextPeriods = d.periods.map((item, j) => (j === pIdx ? { ...item, open: e.target.value } : item));
                                  updateDay(idx, { periods: nextPeriods });
                                }}
                                aria-label={`${d.day} open time`}
                                className="h-9 rounded border border-[#D0D5DD] px-2 text-[13px]"
                              />
                              <span className="text-[#667085]">to</span>
                              <input
                                type="time"
                                value={p.close}
                                onChange={(e) => {
                                  const nextPeriods = d.periods.map((item, j) => (j === pIdx ? { ...item, close: e.target.value } : item));
                                  updateDay(idx, { periods: nextPeriods });
                                }}
                                aria-label={`${d.day} close time`}
                                className="h-9 rounded border border-[#D0D5DD] px-2 text-[13px]"
                              />
                              {pIdx === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => addPeriod(idx)}
                                  title="Add split shift"
                                  className="p-1 text-[#475467] hover:text-[#101828]"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => removePeriod(idx, pIdx)}
                                  title="Remove shift"
                                  className="p-1 text-[#B42318]"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-md border border-[#D0D5DD] bg-white px-5 h-11 text-[14px] font-medium text-[#344054] hover:bg-[#F8F9FB]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </button>
        <button
          type="submit"
          style={{ backgroundColor: '#D92D20', color: '#FFFFFF' }}
          className="inline-flex items-center gap-2 rounded-md bg-[#D92D20] px-6 h-11 text-[14px] font-medium !text-white hover:bg-[#B42318] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] focus-visible:ring-offset-2"
        >
          <span>Review subscription</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
