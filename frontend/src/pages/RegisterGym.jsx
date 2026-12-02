import React, { useState } from 'react';
import { Building2, User, Mail, Phone, Lock, MapPin, ArrowRight, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import authService from '../services/auth.js';
import { DEFAULT_SAAS_BRAND } from '../config/branding.js';

export default function RegisterGym({ onNavigate }) {
  const [formData, setFormData] = useState({
    gymName: '',
    ownerName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    country: 'India',
    state: '',
    city: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const navigateTo = (path) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const validate = () => {
    const errs = {};
    if (!formData.gymName.trim() || formData.gymName.trim().length < 2) {
      errs.gymName = 'Gym / business name is required (min 2 characters).';
    }
    if (!formData.ownerName.trim() || formData.ownerName.trim().length < 2) {
      errs.ownerName = 'Owner full name is required.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      errs.email = 'Please enter a valid email address.';
    }
    const digits = formData.phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      errs.phone = 'Please enter a valid phone number.';
    }
    if (!formData.password || formData.password.length < 8 || !/[a-zA-Z]/.test(formData.password) || !/[0-9]/.test(formData.password)) {
      errs.password = 'Password must be 8+ characters with at least 1 letter and 1 number.';
    }
    if (formData.password !== formData.confirmPassword) {
      errs.confirmPassword = 'Passwords do not match.';
    }
    if (!formData.country.trim()) errs.country = 'Country is required.';
    if (!formData.state.trim()) errs.state = 'State is required.';
    if (!formData.city.trim()) errs.city = 'City is required.';
    return errs;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError(null);
    const v = validate();
    if (Object.keys(v).length > 0) {
      setErrors(v);
      return;
    }
    setErrors({});
    setIsSubmitting(true);
    try {
      await authService.registerGym(formData);
      navigateTo('/admin/onboarding');
    } catch (err) {
      setServerError(err.message || 'Unable to register gym. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const field = (key, label, icon, props = {}) => {
    const Icon = icon;
    return (
      <div>
        <label className="block text-xs font-semibold uppercase tracking-wider text-[#B8B8B8] mb-1.5">{label}</label>
        <div className="relative">
          <Icon className="w-4 h-4 text-[#888] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={formData[key]}
            onChange={(e) => {
              setFormData((p) => ({ ...p, [key]: e.target.value }));
              if (errors[key]) setErrors((p) => ({ ...p, [key]: null }));
            }}
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#111111] border border-[#303030] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#EB3E2E]"
            {...props}
          />
        </div>
        {errors[key] && <p className="text-[11px] text-[#EB3E2E] mt-1">{errors[key]}</p>}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#0D0D0D] text-[#F5F5F5] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl bg-[#181818] border border-[#2B2B2B] rounded-2xl p-6 sm:p-8 shadow-2xl">
        <div className="mb-6">
          <p className="text-xs uppercase tracking-[0.2em] text-[#EB3E2E] font-semibold mb-1">{DEFAULT_SAAS_BRAND.name}</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Register Your Gym</h1>
          <p className="text-xs sm:text-sm text-[#A5A5A5] mt-1">
            Create an independent gym workspace with your own branches, plans, members, and biometric devices.
          </p>
        </div>

        {serverError && (
          <div className="mb-5 p-3.5 rounded-xl bg-[#EB3E2E]/10 border border-[#EB3E2E]/30 text-xs text-[#EB3E2E] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{serverError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {field('gymName', 'Gym / Business Name', Building2, { placeholder: 'e.g. Iron Peak Fitness' })}
            {field('ownerName', 'Owner Full Name', User, { placeholder: 'e.g. Karthik Raja' })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {field('email', 'Work Email', Mail, { type: 'email', placeholder: 'owner@yourgym.com' })}
            {field('phone', 'Phone Number', Phone, { placeholder: '+91 98765 43210' })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {field('country', 'Country', MapPin, { placeholder: 'India' })}
            {field('state', 'State', MapPin, { placeholder: 'Tamil Nadu' })}
            {field('city', 'City', MapPin, { placeholder: 'Chennai' })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#B8B8B8] mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#888] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={formData.password}
                  onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))}
                  placeholder="Min 8 chars, letter + number"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#111111] border border-[#303030] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#EB3E2E]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#888] hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && <p className="text-[11px] text-[#EB3E2E] mt-1">{errors.password}</p>}
            </div>

            {field('confirmPassword', 'Confirm Password', CheckCircle2, {
              type: showPassword ? 'text' : 'password',
              placeholder: 'Re-enter password',
            })}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full mt-2 py-3 rounded-xl bg-[#EB3E2E] hover:bg-[#d43526] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>{isSubmitting ? 'Creating Gym Workspace...' : 'Create Gym Account'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#2A2A2A] flex flex-wrap items-center justify-between gap-2 text-xs text-[#A0A0A0]">
          <span>
            Already registered?{' '}
            <button type="button" onClick={() => navigateTo('/login')} className="text-[#EB3E2E] hover:underline font-medium">
              Sign in
            </button>
          </span>
          <span>
            Joining as a member?{' '}
            <button type="button" onClick={() => navigateTo('/signup')} className="text-[#F5F5F5] hover:underline font-medium">
              Member signup
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
