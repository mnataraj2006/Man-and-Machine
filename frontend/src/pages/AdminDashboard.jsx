import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  LogOut,
  ShieldAlert,
  Users,
  MapPin,
  Building,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import authService from '../services/auth.js';

export default function AdminDashboard({ onNavigate, onLogout }) {
  const [currentUser, setCurrentUser] = useState(authService.getUser());

  useEffect(() => {
    const fetchUser = async () => {
      const user = await authService.getMe();
      if (user) setCurrentUser(user);
    };
    fetchUser();
  }, []);

  const handleLogout = () => {
    authService.logout();
    if (onLogout) {
      onLogout();
    } else if (onNavigate) {
      onNavigate('/login');
    } else {
      window.history.pushState({}, '', '/login');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F5F5F7] flex flex-col justify-between selection:bg-[#D62E1F] selection:text-white">
      {/* ── HEADER ── */}
      <header className="h-16 sm:h-20 px-4 sm:px-8 bg-[#09090B]/95 backdrop-blur-md border-b border-[#2A2A32] flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 border border-[#2A2A32]">
            <img src="/logo.jpg" alt="Man & Machine Logo" className="w-full h-full object-contain" />
          </div>
          <div className="flex flex-col">
            <span
              className="font-bold text-sm sm:text-base text-[#F5F5F7] uppercase tracking-tight"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              MAN &amp; MACHINE
            </span>
            <span className="text-[11px] uppercase tracking-widest text-[#F24B3D] font-semibold">
              ADMINISTRATOR CONSOLE
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white bg-[#111114] hover:bg-[#D62E1F] border border-[#2A2A32] hover:border-[#F24B3D] transition-all py-2 px-4 rounded-xl cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>LOG OUT</span>
        </button>
      </header>

      {/* ── MAIN CONTENT ── */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col justify-center">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D62E1F]/10 border border-[#F24B3D]/30 text-[#F24B3D] text-xs font-bold uppercase tracking-wider w-fit">
              <ShieldAlert className="w-4 h-4 text-[#F24B3D]" />
              <span>AUTHORIZED ADMIN ACCESS ONLY</span>
            </div>
            <h1
              className="uppercase font-bold tracking-tight text-[#F5F5F7]"
              style={{
                fontFamily: "'Barlow', sans-serif",
                fontSize: 'clamp(1.75rem, 3.5vw, 2.75rem)',
              }}
            >
              ADMIN COMMAND CENTER.
            </h1>
            <p className="text-sm text-[#9CA0A8]">
              Welcome, <strong className="text-[#F5F5F7]">{currentUser?.name || 'Administrator'}</strong>. Multi-branch management and security operations.
            </p>
          </div>

          {/* Admin Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[#1E1E24] border border-[#2A2A32] rounded-2xl p-5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-[#9CA0A8] uppercase">BRANCHES</span>
                <Building className="w-4 h-4 text-[#F24B3D]" />
              </div>
              <span className="text-2xl font-bold text-[#F5F5F7]">3 ACTIVE</span>
              <span className="text-xs text-[#9CA0A8]">Kovilpatti • Karur • Sivakasi</span>
            </div>

            <div className="bg-[#1E1E24] border border-[#2A2A32] rounded-2xl p-5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-[#9CA0A8] uppercase">USER ROLES</span>
                <Users className="w-4 h-4 text-[#F24B3D]" />
              </div>
              <span className="text-2xl font-bold text-[#F5F5F7]">3 TIERS</span>
              <span className="text-xs text-[#9CA0A8]">ADMIN • TRAINER • CLIENT</span>
            </div>

            <div className="bg-[#1E1E24] border border-[#2A2A32] rounded-2xl p-5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-[#9CA0A8] uppercase">SECURITY</span>
                <KeyRound className="w-4 h-4 text-[#F24B3D]" />
              </div>
              <span className="text-2xl font-bold text-emerald-400">ENFORCED</span>
              <span className="text-xs text-[#9CA0A8]">JWT Bearer + Role Guard</span>
            </div>
          </div>

          {/* Trainer Account Management Notice */}
          <div className="bg-[#111114] border border-[#2A2A32] rounded-2xl p-6 flex flex-col gap-3">
            <h3
              className="text-base font-bold uppercase text-[#F5F5F7]"
              style={{ fontFamily: "'Barlow', sans-serif" }}
            >
              TRAINER ACCOUNT PROVISIONING
            </h3>
            <p className="text-xs sm:text-sm text-[#9CA0A8] leading-relaxed">
              In accordance with platform security rules, TRAINER accounts cannot be created via public registration.
              Administrators create, assign, and manage trainers per branch from this console.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <span className="px-3 py-1.5 rounded-lg bg-[#1E1E24] border border-[#2A2A32] text-xs font-bold text-[#F24B3D]">
                STATUS: PROVISIONING READY
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full bg-[#09090B] border-t border-[#2A2A32] py-4 px-6 text-center text-xs text-[#9CA0A8]">
        <span>© 2026 MAN &amp; MACHINE FITNESS. Administrator Environment.</span>
      </footer>
    </div>
  );
}
