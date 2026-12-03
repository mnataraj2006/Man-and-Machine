import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Phone,
  MapPin,
  Save,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Target,
  Dumbbell,
} from 'lucide-react';
import clientService from '../../services/clientService.js';
import authService from '../../services/auth.js';

export default function Profile() {
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    fitnessGoal: 'Muscle Building',
    experienceLevel: 'Beginner',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusNotice, setStatusNotice] = useState(null);

  useEffect(() => {
    let isMounted = true;
    const fetchProfile = async () => {
      try {
        setLoading(true);
        const res = await clientService.getProfile();
        if (isMounted && res.user) {
          setProfileData(res);
          setFormData({
            name: res.user.name || '',
            phone: res.user.phone || '',
            fitnessGoal: res.profile?.fitnessGoal || 'Muscle Building',
            experienceLevel: res.profile?.experienceLevel || 'Beginner',
          });
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    fetchProfile();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setStatusNotice(null);

    try {
      await clientService.updateProfile(formData);
      // Refresh local auth cache
      await authService.getMe();
      setStatusNotice({
        type: 'success',
        message: 'Your athlete profile details have been successfully updated.',
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        message: err.message || 'Failed to update profile.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6 animate-pulse">
        <div className="h-10 bg-[#16161A] rounded-xl w-64" />
        <div className="h-96 bg-[#16161A] rounded-2xl" />
      </div>
    );
  }

  const { user, profile } = profileData || {};

  return (
    <div className="flex flex-col gap-6 sm:gap-8 max-w-4xl">
      {/* ── HEADER ── */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
          ACCOUNT IDENTITY
        </span>
        <h1
          className="uppercase font-bold tracking-tight text-[#F5F5F7]"
          style={{
            fontFamily: "'Barlow', sans-serif",
            fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)',
          }}
        >
          ATHLETE PROFILE.
        </h1>
        <p className="text-xs sm:text-sm text-[#9CA0A8]">
          Manage your personal information, contact credentials, and primary fitness goals.
        </p>
      </div>

      {/* Notice Banner */}
      {statusNotice && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center gap-3 ${
            statusNotice.type === 'success'
              ? 'bg-[#16161A] border-emerald-500/80 text-emerald-400'
              : 'bg-[#16161A] border-red-500/80 text-red-400'
          }`}
        >
          {statusNotice.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0" />
          )}
          <span>{statusNotice.message}</span>
        </div>
      )}

      {/* ── PROFILE FORM CARD ── */}
      <div className="p-6 sm:p-8 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col gap-6">
        <div className="flex items-center gap-4 border-b border-[#2A2A32] pb-6">
          <div className="w-16 h-16 rounded-2xl bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D] text-2xl font-bold">
            {user?.name ? user.name.charAt(0).toUpperCase() : 'M'}
          </div>
          <div className="flex flex-col">
            <span
              className="text-lg sm:text-xl font-bold uppercase text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              {user?.name}
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-[#D62E1F]/10 text-[#F24B3D] border border-[#F24B3D]/30">
                ROLE: {user?.role || 'CLIENT'}
              </span>
              <span className="text-xs text-[#9CA0A8]">{user?.branchId?.city || user?.branchId?.name || 'Primary Branch'}</span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {/* Editable: Full Name & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold uppercase text-[#F5F5F7]">
                FULL NAME
              </label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                required
                className="bg-[#1E1E24] border border-[#2A2A32] rounded-xl px-4 py-3 text-sm text-[#F5F5F7] focus:outline-none focus:border-[#F24B3D]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold uppercase text-[#F5F5F7]">
                MOBILE NUMBER
              </label>
              <input
                type="tel"
                name="phone"
                value={formData.phone}
                onChange={handleChange}
                placeholder="+91 XXXXXXXXXX"
                className="bg-[#1E1E24] border border-[#2A2A32] rounded-xl px-4 py-3 text-sm text-[#F5F5F7] focus:outline-none focus:border-[#F24B3D]"
              />
            </div>
          </div>

          {/* Read-Only: Email & Branch (Locked for security) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase text-[#9CA0A8]">
                  REGISTERED EMAIL
                </label>
                <span className="text-[11px] text-[#9CA0A8]/70">Locked to identity</span>
              </div>
              <input
                type="email"
                disabled
                value={user?.email || ''}
                className="bg-[#1E1E24]/50 border border-[#2A2A32]/50 rounded-xl px-4 py-3 text-sm text-[#9CA0A8] cursor-not-allowed"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase text-[#9CA0A8]">
                  PRIMARY BRANCH ASSIGNMENT
                </label>
                <span className="text-[11px] text-[#9CA0A8]/70">Admin managed</span>
              </div>
              <input
                type="text"
                disabled
                value={user?.branchId ? `${user.branchId.city || user.branchId.name}${user.branchId.name && user.branchId.city ? ` (${user.branchId.name})` : ''}` : 'Primary Branch'}
                className="bg-[#1E1E24]/50 border border-[#2A2A32]/50 rounded-xl px-4 py-3 text-sm text-[#9CA0A8] cursor-not-allowed"
              />
            </div>
          </div>

          {/* Editable Goals & Experience */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold uppercase text-[#F5F5F7]">
                PRIMARY FITNESS GOAL
              </label>
              <select
                name="fitnessGoal"
                value={formData.fitnessGoal}
                onChange={handleChange}
                className="bg-[#1E1E24] border border-[#2A2A32] rounded-xl px-4 py-3 text-sm text-[#F5F5F7] focus:outline-none focus:border-[#F24B3D]"
              >
                <option value="Muscle Building">Muscle Building / Hypertrophy</option>
                <option value="Weight Loss">Fat Loss &amp; Lean Toning</option>
                <option value="Strength Training">Pure Strength &amp; Power</option>
                <option value="General Fitness">General Health &amp; Mobility</option>
                <option value="Stamina &amp; Conditioning">Stamina &amp; Conditioning</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold uppercase text-[#F5F5F7]">
                EXPERIENCE LEVEL
              </label>
              <select
                name="experienceLevel"
                value={formData.experienceLevel}
                onChange={handleChange}
                className="bg-[#1E1E24] border border-[#2A2A32] rounded-xl px-4 py-3 text-sm text-[#F5F5F7] focus:outline-none focus:border-[#F24B3D]"
              >
                <option value="Beginner">Beginner (0 — 6 months)</option>
                <option value="Intermediate">Intermediate (6 months — 2 years)</option>
                <option value="Advanced">Advanced (2+ years dedicated)</option>
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-[#2A2A32] flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white font-bold text-xs uppercase tracking-wider transition-all shadow-[0_0_15px_rgba(235,62,46,0.25)] cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <span>SAVING CHANGES...</span>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>SAVE PROFILE CHANGES</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
