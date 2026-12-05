import React, { useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import {
  COUNTRIES,
  EMAIL_REGEX,
  GSTIN_REGEX,
  GYM_CATEGORIES,
  INDIAN_STATES,
  getCountryMeta,
  suggestIndianStateFromPin,
} from './registrationConstants.js';

export default function GymLocationStep({
  gym,
  onChangeGym,
  onCountryDefaults,
  onBack,
  onContinue,
}) {
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);

  const countryMeta = getCountryMeta(gym.country);
  const isIndia = countryMeta.code === 'IN';

  const markTouched = (field) => setTouched((t) => ({ ...t, [field]: true }));

  const validate = () => {
    const errs = {};
    if (!gym.name || gym.name.trim().length < 2) errs.name = 'Enter your gym or business name (at least 2 characters).';
    if (!gym.email || !EMAIL_REGEX.test(gym.email.trim())) errs.email = 'Enter a valid business email address.';
    const digits = String(gym.phone || '').replace(/\D/g, '');
    if (!digits || !countryMeta.phoneRegex.test(digits)) {
      errs.phone = isIndia
        ? 'Enter a valid 10-digit Indian mobile number.'
        : `Enter a valid phone number for ${countryMeta.name}.`;
    }
    if (gym.gstin && !GSTIN_REGEX.test(gym.gstin.trim().toUpperCase())) {
      errs.gstin = 'Enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5) or leave blank.';
    }
    if (!gym.country) errs.country = 'Select a country.';
    if (!gym.state || !gym.state.trim()) errs.state = 'Select or enter your state or region.';
    if (!gym.city || !gym.city.trim()) errs.city = 'Enter your city or town.';
    if (gym.postalCode && !countryMeta.postalRegex.test(gym.postalCode.trim())) {
      errs.postalCode = `Enter a valid ${countryMeta.postalLabel.toLowerCase()}.`;
    }
    if (!gym.address || gym.address.trim().length < 4) errs.address = 'Enter your street address.';
    return errs;
  };

  const errors = validate();
  const showError = (field) => (touched[field] || submitted) && errors[field];

  const handleCountryChange = (nextCountry) => {
    const meta = getCountryMeta(nextCountry);
    onChangeGym({ ...gym, country: nextCountry, state: '' });
    onCountryDefaults?.(meta);
  };

  const handlePinChange = (val) => {
    const next = { ...gym, postalCode: val };
    if (isIndia && !gym.state) {
      const suggested = suggestIndianStateFromPin(val);
      if (suggested) next.state = suggested;
    }
    onChangeGym(next);
  };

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
          Tell us about your gym
        </h1>
        <p className="mt-1.5 text-[15px] text-[#475467]">
          Enter your business information to create your GymOS workspace.
        </p>
      </div>

      {/* Section A: Business information */}
      <section className="rounded-lg border border-[#E4E7EC] bg-white p-6 space-y-5">
        <h2 className="text-[18px] font-semibold text-[#101828]">Business information</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="gym-name" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Gym / business name <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="gym-name"
              type="text"
              autoComplete="organization"
              value={gym.name}
              onChange={(e) => onChangeGym({ ...gym, name: e.target.value })}
              onBlur={() => markTouched('name')}
              placeholder="e.g. Apex Strength Studio"
              className={inputClass('name')}
            />
            {showError('name') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.name}</p>}
          </div>

          <div>
            <label htmlFor="gym-legal-name" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Legal entity name <span className="text-[#667085] font-normal">(optional)</span>
            </label>
            <input
              id="gym-legal-name"
              type="text"
              value={gym.legalName || ''}
              onChange={(e) => onChangeGym({ ...gym, legalName: e.target.value })}
              placeholder="Registered company or LLP name"
              className={inputClass('legalName')}
            />
          </div>

          <div>
            <label htmlFor="gym-category" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Gym category
            </label>
            <select
              id="gym-category"
              value={gym.gymType || GYM_CATEGORIES[0]}
              onChange={(e) => onChangeGym({ ...gym, gymType: e.target.value })}
              className={inputClass('gymType')}
            >
              {GYM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="gym-email" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Business email <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="gym-email"
              type="email"
              autoComplete="email"
              value={gym.email}
              onChange={(e) => onChangeGym({ ...gym, email: e.target.value })}
              onBlur={() => markTouched('email')}
              placeholder="contact@yourgym.com"
              className={inputClass('email')}
            />
            {showError('email') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.email}</p>}
          </div>

          <div>
            <label htmlFor="gym-phone" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Business phone <span className="text-[#D92D20]">*</span>
            </label>
            <div className="flex">
              <span className="inline-flex items-center rounded-l-md border border-r-0 border-[#D0D5DD] bg-[#F8F9FB] px-3 text-[14px] font-medium text-[#475467]">
                {countryMeta.dialCode}
              </span>
              <input
                id="gym-phone"
                type="tel"
                autoComplete="tel-national"
                value={gym.phone}
                onChange={(e) => onChangeGym({ ...gym, phone: e.target.value })}
                onBlur={() => markTouched('phone')}
                placeholder={isIndia ? '9876543210' : 'Phone number'}
                className={`${inputClass('phone')} rounded-l-none`}
              />
            </div>
            {showError('phone') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.phone}</p>}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="gym-gstin" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              GSTIN <span className="text-[#667085] font-normal">(optional — for GST tax invoices)</span>
            </label>
            <input
              id="gym-gstin"
              type="text"
              maxLength={15}
              value={gym.gstin || ''}
              onChange={(e) => onChangeGym({ ...gym, gstin: e.target.value.toUpperCase() })}
              onBlur={() => markTouched('gstin')}
              placeholder="15-character GSTIN"
              className={inputClass('gstin')}
            />
            {showError('gstin') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.gstin}</p>}
          </div>
        </div>
      </section>

      {/* Section B: Business location */}
      <section className="rounded-lg border border-[#E4E7EC] bg-white p-6 space-y-5">
        <h2 className="text-[18px] font-semibold text-[#101828]">Business location</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="gym-country" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Country <span className="text-[#D92D20]">*</span>
            </label>
            <select
              id="gym-country"
              autoComplete="country-name"
              value={gym.country}
              onChange={(e) => handleCountryChange(e.target.value)}
              className={inputClass('country')}
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="gym-postal" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              {countryMeta.postalLabel} <span className="text-[#667085] font-normal">(optional)</span>
            </label>
            <input
              id="gym-postal"
              type="text"
              autoComplete="postal-code"
              value={gym.postalCode || ''}
              onChange={(e) => handlePinChange(e.target.value)}
              onBlur={() => markTouched('postalCode')}
              placeholder={isIndia ? '6-digit PIN code' : countryMeta.postalLabel}
              className={inputClass('postalCode')}
            />
            {showError('postalCode') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.postalCode}</p>}
          </div>

          <div>
            <label htmlFor="gym-state" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              State / region <span className="text-[#D92D20]">*</span>
            </label>
            {isIndia ? (
              <select
                id="gym-state"
                autoComplete="address-level1"
                value={gym.state}
                onChange={(e) => onChangeGym({ ...gym, state: e.target.value })}
                onBlur={() => markTouched('state')}
                className={inputClass('state')}
              >
                <option value="">Select state</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            ) : (
              <input
                id="gym-state"
                type="text"
                autoComplete="address-level1"
                value={gym.state}
                onChange={(e) => onChangeGym({ ...gym, state: e.target.value })}
                onBlur={() => markTouched('state')}
                placeholder="State or province"
                className={inputClass('state')}
              />
            )}
            {showError('state') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.state}</p>}
          </div>

          <div>
            <label htmlFor="gym-city" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              City / town <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="gym-city"
              type="text"
              autoComplete="address-level2"
              value={gym.city}
              onChange={(e) => onChangeGym({ ...gym, city: e.target.value })}
              onBlur={() => markTouched('city')}
              placeholder="e.g. Chennai"
              className={inputClass('city')}
            />
            {showError('city') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.city}</p>}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="gym-address" className="block text-[13px] font-medium text-[#344054] mb-1.5">
              Street address <span className="text-[#D92D20]">*</span>
            </label>
            <input
              id="gym-address"
              type="text"
              autoComplete="street-address"
              value={gym.address}
              onChange={(e) => onChangeGym({ ...gym, address: e.target.value })}
              onBlur={() => markTouched('address')}
              placeholder="Building, street, and locality"
              className={inputClass('address')}
            />
            {showError('address') && <p className="mt-1 text-[12px] text-[#B42318]">{errors.address}</p>}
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
          <span>Continue to owner account</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
