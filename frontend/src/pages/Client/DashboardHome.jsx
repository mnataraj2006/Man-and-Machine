import React, { useState, useEffect } from 'react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { getChartTheme } from '../../utils/chartTheme.js';
import {
  CalendarCheck,
  Dumbbell,
  ShieldCheck,
  Flame,
  ArrowRight,
  UserCheck,
  Clock,
  Sparkles,
  ChevronRight,
  AlertCircle,
  Activity,
  CheckCircle2,
  CreditCard,
  Fingerprint,
} from 'lucide-react';
import clientService from '../../services/clientService.js';
import authService from '../../services/auth.js';
import { DEFAULT_SAAS_BRAND, getTenantBrand } from '../../config/branding.js';
import TrainerAvatar from '../../components/UI/TrainerAvatar.jsx';

export default function DashboardHome({ onNavigate }) {
  const { resolvedTheme } = useTheme();
  const chartTheme = getChartTheme(resolvedTheme);
  const currentUser = authService.getUser();
  const isEmployee = currentUser?.role === 'EMPLOYEE';
  const [data, setData] = useState(null);
  const [bioStatus, setBioStatus] = useState(null);
  const [loading, setLoading] = useState(!isEmployee);
  const [error, setError] = useState(null);

  const fetchDashboard = async () => {
    if (isEmployee) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const [res, bioRes] = await Promise.all([
        clientService.getDashboardSummary(),
        clientService.getBiometricStatus().catch(() => null),
      ]);
      setData(res);
      setBioStatus(bioRes);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const handleNav = (path) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  if (isEmployee) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-[#2A2A32] bg-[#16161A] p-6 space-y-2">
          <h1 className="mm-page-title">Staff Account Workspace</h1>
          <p className="text-sm text-[#C2C5CC]">
            Signed in as <strong className="text-[#F5F5F7]">{currentUser?.name || 'Staff Member'}</strong> ({currentUser?.email}).
          </p>
          <p className="text-xs text-[#9CA0A8] leading-relaxed">
            Employee biometric enrollments, attendance punches, and directory status are managed directly by your Gym Administrator in the HR &amp; Biometric Console.
          </p>
          <div className="pt-3 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => handleNav('/client/settings')}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] text-white text-xs font-semibold cursor-pointer"
            >
              Account &amp; Appearance Settings
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-6 animate-pulse">
        <div className="h-10 bg-[#16161A] rounded-xl w-64" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="h-28 bg-[#16161A] rounded-2xl" />
          <div className="h-28 bg-[#16161A] rounded-2xl" />
          <div className="h-28 bg-[#16161A] rounded-2xl" />
          <div className="h-28 bg-[#16161A] rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-72 bg-[#16161A] rounded-2xl" />
          <div className="h-72 bg-[#16161A] rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-2xl bg-[#16161A] border border-red-500/30 flex flex-col items-center justify-center text-center gap-4">
        <AlertCircle className="w-10 h-10 text-red-400" />
        <div className="flex flex-col gap-1">
          <span className="text-base font-bold text-[#F5F5F7] uppercase">Unable to Load Dashboard</span>
          <p className="text-xs text-[#9CA0A8] max-w-md">{error}</p>
        </div>
        <button
          type="button"
          onClick={fetchDashboard}
          className="px-5 py-2.5 rounded-xl bg-[#D62E1F] text-white font-bold text-xs uppercase tracking-wider cursor-pointer hover:bg-[#FF493B]"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  const { stats, todaysWorkout, weeklyActivity, membership, trainer, recentActivities, client } = data || {};
  const isTrainerAssigned = Boolean(data?.trainerAssigned);
  const hasActiveMembership = Boolean(data?.hasActiveMembership);

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      {/* ── 1. WELCOME GREETING BANNER ── */}
      <div className="flex flex-col gap-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#16161A] border border-[#2A2A32] text-[11px] uppercase font-bold tracking-widest text-[#F24B3D] w-fit">
          <span>{client?.branch?.name || getTenantBrand(currentUser).appName}</span>
          <span>•</span>
          <span>{isTrainerAssigned ? 'COACHED ATHLETE' : 'SELF-TRAINED ATHLETE'}</span>
        </div>

        <h1
          className="uppercase font-bold tracking-tight text-[#F5F5F7]"
          style={{
            fontFamily: "'Barlow', sans-serif",
            fontSize: 'clamp(1.75rem, 3.2vw, 2.75rem)',
            lineHeight: '1.1',
          }}
        >
          WELCOME, <span className="text-[#F24B3D]">{client?.name || 'ATHLETE'}.</span>
        </h1>
        <p className="text-xs sm:text-sm text-[#9CA0A8]">
          {isTrainerAssigned
            ? 'Every rep counts. Follow your coach’s prescribed split and stay consistent.'
            : 'Discipline over shortcuts. Full access to the facility floor and training stations.'}
        </p>
      </div>

      {/* ── 2. QUICK STATISTICS (4 CARDS) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Stat 1: Monthly Attendance */}
        <div
          onClick={() => handleNav('/client/attendance')}
          className="p-4 sm:p-5 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between hover:border-[#F24B3D]/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[#9CA0A8] uppercase tracking-wider">MONTHLY VISITS</span>
            <div className="w-7 h-7 rounded-lg bg-[#D62E1F]/10 flex items-center justify-center text-[#F24B3D]">
              <CalendarCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-bold text-[#F5F5F7]" style={{ fontFamily: "'Barlow', sans-serif" }}>
              {stats?.attendanceThisMonth ?? 0}
            </span>
            <span className="text-[11px] text-[#9CA0A8]">sessions</span>
          </div>
        </div>

        {/* Stat 2: Conditional Workouts Done (Coached) vs Training Track (Self-Trained) */}
        {isTrainerAssigned ? (
          <div
            onClick={() => handleNav('/client/workouts')}
            className="p-4 sm:p-5 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between hover:border-[#F24B3D]/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono text-[#9CA0A8] uppercase tracking-wider">WORKOUTS DONE</span>
              <div className="w-7 h-7 rounded-lg bg-[#D62E1F]/10 flex items-center justify-center text-[#F24B3D]">
                <Dumbbell className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold text-[#F5F5F7]" style={{ fontFamily: "'Barlow', sans-serif" }}>
                {stats?.completedWorkouts ?? 0}
              </span>
              <span className="text-[11px] text-[#9CA0A8]">logged</span>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between hover:border-[#F24B3D]/40 transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono text-[#9CA0A8] uppercase tracking-wider">TRAINING TRACK</span>
              <div className="w-7 h-7 rounded-lg bg-[#D62E1F]/10 flex items-center justify-center text-[#F24B3D]">
                <Activity className="w-4 h-4" />
              </div>
            </div>
            <div className="flex flex-col">
              <span className="text-base sm:text-lg font-bold text-[#F24B3D] uppercase tracking-tight">
                SELF-TRAINED
              </span>
              <span className="text-[11px] text-[#9CA0A8]">
                Open gym floor access
              </span>
            </div>
          </div>
        )}

        {/* Stat 3: Current Membership */}
        <div
          onClick={() => handleNav('/client/membership')}
          className="p-4 sm:p-5 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between hover:border-[#F24B3D]/40 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[#9CA0A8] uppercase tracking-wider">MEMBERSHIP</span>
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                hasActiveMembership
                  ? 'bg-emerald-500/10 text-emerald-400'
                  : 'bg-[#D62E1F]/10 text-[#F24B3D]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="flex flex-col">
            <span
              className={`text-base sm:text-lg font-bold uppercase tracking-tight truncate ${
                hasActiveMembership ? 'text-emerald-400' : 'text-[#F24B3D]'
              }`}
            >
              {hasActiveMembership ? membership?.status || 'ACTIVE' : 'NO MEMBERSHIP'}
            </span>
            <span className="text-[11px] text-[#9CA0A8] truncate">
              {hasActiveMembership
                ? `${membership?.daysRemaining} days left`
                : 'Buy membership →'}
            </span>
          </div>
        </div>

        {/* Stat 4: Training Streak */}
        <div
          onClick={() => handleNav('/client/progress')}
          className="p-4 sm:p-5 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between hover:border-[#F24B3D]/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[#9CA0A8] uppercase tracking-wider">CURRENT STREAK</span>
            <div className="w-7 h-7 rounded-lg bg-[#D62E1F]/10 flex items-center justify-center text-[#F24B3D]">
              <Flame className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-bold text-[#F24B3D]" style={{ fontFamily: "'Barlow', sans-serif" }}>
              {stats?.trainingStreak ?? 0}
            </span>
            <span className="text-[11px] text-[#9CA0A8]">days consistency</span>
          </div>
        </div>
      </div>

      {/* ── BIOMETRIC REGISTRATION INVITATION CARD ── */}
      {bioStatus?.eligible && bioStatus?.enrollment?.status !== 'ENROLLED' && (
        <div className="p-5 rounded-2xl bg-[#16161A] border border-[#F03B2E]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#F03B2E]/15 border border-[#F03B2E]/35 flex items-center justify-center text-[#F03B2E] shrink-0">
              <Fingerprint className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#F03B2E] font-bold block">
                {bioStatus.enrollment?.status && !['NOT_STARTED', 'INVITED'].includes(bioStatus.enrollment.status)
                  ? `BIOMETRIC STATUS: ${bioStatus.enrollment.status.replace(/_/g, ' ')}`
                  : 'BIOMETRIC ENROLLMENT AVAILABLE'}
              </span>
              <h3 className="font-display text-lg font-bold uppercase text-[#F5F5F7]">
                Complete Your Biometric Registration
              </h3>
              <p className="text-xs text-[#9CA0A8] mt-0.5">
                Register your face securely to enjoy quick and convenient check-ins at {getTenantBrand(currentUser).appName}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleNav('/client/biometric')}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F03B2E] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider shrink-0 cursor-pointer"
          >
            {['NOT_STARTED', 'INVITED', 'REJECTED', 'FAILED'].includes(bioStatus.enrollment?.status || 'INVITED')
              ? 'Start Face Registration'
              : 'View Biometric Status'}
          </button>
        </div>
      )}

      {/* ── 3. TODAY'S WORKOUT & WEEKLY ACTIVITY ROW ── */}
      {isTrainerAssigned ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left (2 Cols): Today's Workout Card */}
          <div className="lg:col-span-2 p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between shadow-[0_4px_24px_rgba(0,0,0,0.5)] relative overflow-hidden">
            <div className="absolute top-0 right-0 w-48 h-48 bg-[#D62E1F]/5 rounded-full blur-3xl pointer-events-none" />

            {todaysWorkout ? (
              <div className="flex flex-col gap-5">
                <div className="flex items-center justify-between border-b border-[#2A2A32] pb-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
                      TODAY'S PRESCRIBED SESSION • {todaysWorkout.day}
                    </span>
                    <h3
                      className="text-xl sm:text-2xl font-bold uppercase text-[#F5F5F7]"
                      style={{ fontFamily: "'Barlow', sans-serif" }}
                    >
                      {todaysWorkout.focus}
                    </h3>
                  </div>
                  {todaysWorkout.isRestDay ? (
                    <span className="px-3 py-1 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-[#9CA0A8] text-xs font-bold uppercase">
                      REST &amp; RECOVER
                    </span>
                  ) : (
                    <span className="px-3 py-1 rounded-lg bg-[#D62E1F]/10 border border-[#F24B3D]/30 text-[#F24B3D] text-xs font-bold uppercase">
                      {todaysWorkout.exerciseCount} EXERCISES
                    </span>
                  )}
                </div>

                {todaysWorkout.isRestDay ? (
                  <div className="py-8 flex flex-col items-center justify-center text-center gap-2 text-[#9CA0A8]">
                    <Sparkles className="w-8 h-8 text-[#F24B3D]" />
                    <p className="text-sm">Scheduled active recovery day. Hydrate, stretch, and nourish the machine.</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    <span className="text-xs font-bold uppercase text-[#9CA0A8]" style={{ fontFamily: "'Barlow', sans-serif" }}>
                      SAMPLE EXERCISES PREVIEW:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {todaysWorkout.exercises.map((ex, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex flex-col gap-1">
                          <span className="text-xs font-bold text-[#F5F5F7] truncate">{ex.name}</span>
                          <span className="text-[11px] font-mono text-[#F24B3D]">
                            {ex.sets} sets × {ex.reps} reps
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-[#2A2A32] flex items-center justify-between">
                  <span className="text-xs text-[#9CA0A8]">
                    Trainer: <strong className="text-[#F5F5F7]">{todaysWorkout.trainerName || 'Assigned Coach'}</strong>
                  </span>

                  <button
                    type="button"
                    onClick={() => handleNav(`/client/workouts/${todaysWorkout.planId}`)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white font-bold text-xs uppercase tracking-wider transition-all shadow-[0_0_15px_rgba(235,62,46,0.25)] cursor-pointer"
                  >
                    <span>START WORKOUT</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              /* Empty State */
              <div className="py-8 sm:py-12 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F24B3D]">
                  <Dumbbell className="w-6 h-6" />
                </div>
                <div className="flex flex-col gap-1">
                  <span
                    className="text-base sm:text-lg font-bold uppercase text-[#F5F5F7]"
                    style={{ fontFamily: "'Barlow', sans-serif" }}
                  >
                    YOUR NEXT SESSION STARTS HERE
                  </span>
                  <p className="text-xs sm:text-sm text-[#9CA0A8] max-w-sm">
                    Your trainer hasn't assigned a structured workout yet. You can still view assigned programs anytime.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleNav('/client/workouts')}
                  className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1E1E24] hover:border-[#F24B3D] text-[#F5F5F7] border border-[#2A2A32] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <span>OPEN WORKOUT ROSTER</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Right (1 Col): Weekly Activity Visualization */}
          <div className="p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between">
            <div className="flex flex-col gap-1 border-b border-[#2A2A32] pb-3">
              <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
                ATTENDANCE &amp; ACTIVITY
              </span>
              <h3
                className="text-lg font-bold uppercase text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                THIS WEEK'S MATRIX
              </h3>
            </div>

            {/* Visual Weekly Day Bars */}
            <div className="grid grid-cols-7 gap-1.5 py-6">
              {weeklyActivity?.map((item) => (
                <div key={item.day} className="flex flex-col items-center gap-2">
                  <div
                    className={`w-full h-24 rounded-xl flex flex-col justify-end p-1 transition-all border ${
                      item.attended
                        ? 'bg-[#D62E1F]/20 border-[#F24B3D]'
                        : 'bg-[#1E1E24] border-[#2A2A32]'
                    }`}
                  >
                    {item.attended ? (
                      <div
                        className="w-full rounded-lg py-1 flex items-center justify-center"
                        style={{ backgroundColor: chartTheme.accent }}
                      >
                        <CheckCircle2 className="w-3 h-3 text-white" />
                      </div>
                    ) : (
                      <div className="w-full h-1 bg-[#2A2A32] rounded" />
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-[#9CA0A8] font-bold">{item.day}</span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-[#2A2A32] flex items-center justify-between text-xs text-[#9CA0A8]">
              <span>Orange indicates confirmed check-in.</span>
              <button
                type="button"
                onClick={() => handleNav('/client/attendance')}
                className="text-[#F24B3D] hover:underline font-bold uppercase text-[11px]"
              >
                FULL CALENDAR →
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Self-Trained Row 3: Weekly Attendance Matrix & Facility Privileges */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left (2 Cols): Expanded Weekly Attendance Matrix */}
          <div className="lg:col-span-2 p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between shadow-[0_4px_24px_rgba(0,0,0,0.5)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#2A2A32] pb-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
                  TRAINING CONSISTENCY • ATTENDANCE LOG
                </span>
                <h3
                  className="text-xl sm:text-2xl font-bold uppercase text-[#F5F5F7]"
                  style={{ fontFamily: "'Barlow', sans-serif" }}
                >
                  THIS WEEK'S GYM SESSIONS
                </h3>
              </div>
              <span className="px-3 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold uppercase w-fit">
                ACTIVE MEMBER
              </span>
            </div>

            {/* Visual Weekly Day Bars */}
            <div className="grid grid-cols-7 gap-2 sm:gap-3 py-6">
              {weeklyActivity?.map((item) => (
                <div key={item.day} className="flex flex-col items-center gap-2">
                  <div
                    className={`w-full h-28 rounded-xl flex flex-col justify-end p-1.5 transition-all border ${
                      item.attended
                        ? 'bg-[#D62E1F]/20 border-[#F24B3D] shadow-[0_0_12px_rgba(235,62,46,0.2)]'
                        : 'bg-[#1E1E24] border-[#2A2A32]'
                    }`}
                  >
                    {item.attended ? (
                      <div
                        className="w-full rounded-lg py-1.5 flex flex-col items-center justify-center"
                        style={{ backgroundColor: chartTheme.accent }}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                      </div>
                    ) : (
                      <div className="w-full h-1 bg-[#2A2A32] rounded" />
                    )}
                  </div>
                  <span className="text-[11px] sm:text-xs font-mono text-[#9CA0A8] font-bold">{item.day}</span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-[#2A2A32] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#9CA0A8]">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded bg-[#D62E1F]" />
                <span>Confirmed facility attendance</span>
              </div>
              <button
                type="button"
                onClick={() => handleNav('/client/attendance')}
                className="inline-flex items-center gap-1.5 text-[#F24B3D] hover:text-[#FF493B] font-bold uppercase text-xs tracking-wider cursor-pointer"
              >
                <span>VIEW COMPLETE ATTENDANCE LEDGER</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right (1 Col): Facility Operating Schedule & Rules */}
          <div className="p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between">
            <div className="flex flex-col gap-1 border-b border-[#2A2A32] pb-3">
              <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
                FACILITY PROTOCOLS
              </span>
              <h3
                className="text-lg font-bold uppercase text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                OPERATING SCHEDULE
              </h3>
            </div>

            <div className="py-4 flex flex-col gap-3">
              <div className="p-3 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex flex-col gap-1">
                <span className="text-[11px] font-mono text-[#9CA0A8] uppercase">BRANCH FACILITY</span>
                <span className="text-xs font-bold text-[#F5F5F7] uppercase">
                  {client?.branch?.name || getTenantBrand(currentUser).appName}
                </span>
                <span className="text-[11px] text-[#9CA0A8]">
                  {client?.branch?.city || 'Main Branch'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex flex-col gap-0.5">
                  <span className="text-[9.5px] font-mono text-[#F24B3D] uppercase font-bold">MORNING SHIFT</span>
                  <span className="text-xs font-bold text-[#F5F5F7]">05:30 AM - 11:30 AM</span>
                </div>
                <div className="p-2.5 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex flex-col gap-0.5">
                  <span className="text-[9.5px] font-mono text-[#F24B3D] uppercase font-bold">EVENING SHIFT</span>
                  <span className="text-xs font-bold text-[#F5F5F7]">04:30 PM - 09:30 PM</span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#2A2A32] flex items-center justify-between text-xs text-[#9CA0A8]">
              <span>Sunday: 06:00 AM - 12:00 PM</span>
              <span className="text-emerald-400 font-bold text-[11px] uppercase">OPEN TODAY</span>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. MEMBERSHIP SUMMARY & ASSIGNED TRAINER ROW ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Membership Summary */}
        <div className="p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between">
          <div className="flex flex-col gap-1 border-b border-[#2A2A32] pb-3">
            <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
              MEMBERSHIP INTEGRITY
            </span>
            <h3
              className="text-lg font-bold uppercase text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              MEMBERSHIP SUMMARY
            </h3>
          </div>

          {hasActiveMembership && membership ? (
            <div className="py-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#F5F5F7]">{membership.planName}</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  {membership.status || 'ACTIVE'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex flex-col gap-0.5">
                  <span className="text-[11px] font-mono text-[#9CA0A8]">EXPIRY DATE</span>
                  <span className="text-xs font-bold text-[#F5F5F7]">
                    {new Date(membership.expiryDate).toLocaleDateString()}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex flex-col gap-0.5">
                  <span className="text-[11px] font-mono text-[#9CA0A8]">DAYS REMAINING</span>
                  <span className="text-xs font-bold text-[#F24B3D]">{membership.daysRemaining} Days</span>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-between text-xs">
                <span className="text-[#9CA0A8]">Training Track:</span>
                <span className="font-bold text-[#F5F5F7] uppercase">
                  {isTrainerAssigned ? `Personal Trainer (${trainer?.name || 'Assigned Coach'})` : 'Self-Trained'}
                </span>
              </div>
            </div>
          ) : (
            <div className="py-6 flex flex-col items-center justify-center text-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#D62E1F]/10 border border-[#F24B3D]/20 flex items-center justify-center text-[#F24B3D]">
                <CreditCard className="w-6 h-6" />
              </div>
              <div className="flex flex-col gap-1">
                <h4 className="text-sm font-bold uppercase text-[#F5F5F7]" style={{ fontFamily: "'Barlow', sans-serif" }}>
                  NO ACTIVE MEMBERSHIP
                </h4>
                <p className="text-xs text-[#9CA0A8] max-w-sm">
                  Choose a membership plan to start your journey at {getTenantBrand(currentUser).appName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleNav('/client/membership')}
                className="mt-1 px-5 py-2.5 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider transition-all shadow-[0_0_15px_rgba(235,62,46,0.25)]"
              >
                BUY MEMBERSHIP
              </button>
            </div>
          )}

          <div className="pt-3 border-t border-[#2A2A32]">
            <button
              type="button"
              onClick={() => handleNav('/client/membership')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F24B3D] hover:text-[#FF493B] uppercase tracking-wider"
            >
              <span>{hasActiveMembership ? 'VIEW MEMBERSHIP DETAILS' : 'EXPLORE ALL PLANS'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Coached: Trainer Card | Self-Trained: Floor Privileges & Coaching Inquiry */}
        {isTrainerAssigned ? (
          <div className="p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between">
            <div className="flex flex-col gap-1 border-b border-[#2A2A32] pb-3">
              <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
                COACHING PARTNER
              </span>
              <h3
                className="text-lg font-bold uppercase text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                ASSIGNED TRAINER
              </h3>
            </div>

            {trainer ? (
              <div className="py-4 flex items-center gap-4">
                <TrainerAvatar trainer={trainer} size="lg" rounded="rounded-2xl" />
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-bold uppercase text-[#F5F5F7] truncate">{trainer.name}</span>
                  {trainer.specialization && <span className="text-xs text-[#F24B3D] truncate">{trainer.specialization}</span>}
                  <span className="text-[11px] text-[#9CA0A8] truncate">{trainer.experienceYears == null ? 'Experience not provided' : `${trainer.experienceYears} Years Experience`}</span>
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[#9CA0A8]">
                Your trainer assignment is pending. The branch will assign a coach to your account.
              </div>
            )}

            <div className="pt-3 border-t border-[#2A2A32]">
              <button
                type="button"
                onClick={() => handleNav('/client/my-trainer')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F24B3D] hover:text-[#FF493B] uppercase tracking-wider"
              >
                <span>VIEW TRAINER PROFILE</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col justify-between">
            <div className="flex flex-col gap-1 border-b border-[#2A2A32] pb-3">
              <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
                GYM PRIVILEGES
              </span>
              <h3
                className="text-lg font-bold uppercase text-[#F5F5F7]"
                style={{ fontFamily: "'Barlow', sans-serif" }}
              >
                SELF-TRAINED ATHLETE STATUS
              </h3>
            </div>

            <div className="py-4 flex flex-col gap-2.5">
              <div className="flex items-center gap-2 text-xs text-[#F5F5F7]">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Full access to strength equipment and cardio stations.</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-[#F5F5F7]">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Personal locker facilities and shower access included.</span>
              </div>
              <p className="text-[11px] text-[#9CA0A8] leading-relaxed pt-1">
                Want 1-on-1 personal coaching? Browse certified coaches at your branch and schedule an introductory session based on their availability.
              </p>
            </div>

            <div className="pt-3 border-t border-[#2A2A32] flex items-center justify-between">
              <button
                type="button"
                onClick={() => handleNav('/client/my-trainer')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F24B3D] hover:text-[#FF493B] uppercase tracking-wider cursor-pointer"
              >
                <span>BROWSE AVAILABLE TRAINERS</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] text-emerald-400 font-semibold uppercase">READY TO ASSIGN</span>
            </div>
          </div>
        )}
      </div>

      {/* ── 5. RECENT GENUINE ACTIVITY LEDGER ── */}
      <div className="p-6 rounded-2xl bg-[#16161A] border border-[#2A2A32] flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-[#2A2A32] pb-3">
          <div className="flex flex-col">
            <span className="text-[11px] font-mono text-[#F24B3D] uppercase tracking-wider font-bold">
              VERIFIED TIMELINE
            </span>
            <h3
              className="text-base sm:text-lg font-bold uppercase text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              RECENT ACTIVITY
            </h3>
          </div>
          <Activity className="w-5 h-5 text-[#9CA0A8]" />
        </div>

        {recentActivities && recentActivities.length > 0 ? (
          <div className="flex flex-col divide-y divide-[#2A2A32]">
            {recentActivities.map((act) => (
              <div key={act.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                <div className="flex items-start gap-3">
                  <div className="w-2 h-2 rounded-full bg-[#D62E1F] mt-1.5 shrink-0" />
                  <div className="flex flex-col">
                    <span className="font-bold text-[#F5F5F7]">{act.title}</span>
                    <span className="text-[#9CA0A8]">{act.description}</span>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[#9CA0A8] shrink-0">
                  {new Date(act.timestamp).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-[#9CA0A8]">
            Your training journey starts with your first visit. Log workouts and check-in to build your timeline.
          </div>
        )}
      </div>
    </div>
  );
}
