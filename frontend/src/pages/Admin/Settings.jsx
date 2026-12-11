import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import AppearanceSettings from '../../components/Settings/AppearanceSettings.jsx';
import TenantConfiguration from './TenantConfiguration.jsx';
import {
  Settings as SettingsIcon,
  ShieldAlert,
  KeyRound,
  Building,
  CheckCircle2,
  Lock,
  Server,
  Database,
  Smartphone,
  Bell,
  SlidersHorizontal,
  ArrowRight,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import { useAttendanceNotifications } from '../../context/AttendanceNotificationContext.jsx';

export default function Settings({ onNavigate }) {
  const { branches } = useAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'gym-config' ? 'gym-config' : 'general';
  const {
    permissionState,
    desktopEnabled,
    socketConnected,
    requestDesktopPermission,
    setDesktopEnabled,
  } = useAttendanceNotifications();
  const [loading, setLoading] = useState(true);
  const [settingsData, setSettingsData] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await adminService.getSettings();
      setSettingsData(res);
    } catch (err) {
      setError(err.message || 'Failed to fetch settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError('New passwords do not match');
      return;
    }

    if (passwordForm.newPassword.length < 8) {
      setError('New password must be at least 8 characters long');
      return;
    }

    try {
      await adminService.changeAdminPassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setSuccess('Admin credentials successfully updated!');
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      setError(err.message || 'Password update failed');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* ── HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2
            className="text-xl sm:text-2xl font-bold uppercase tracking-tight text-[#F5F5F7]"
            style={{ fontFamily: "'Barlow', sans-serif" }}
          >
            ADMIN SETTINGS &amp; SYSTEM ENVIRONMENT
          </h2>
          <p className="text-xs text-[#9CA0A8]">
            Manage security access credentials, gym branding, localization, and system infrastructure.
          </p>
        </div>
      </div>

      {/* ── CONSOLIDATED SETTINGS TABS ── */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#2A2A32] pb-3">
        <button
          type="button"
          onClick={() => setSearchParams({}, { replace: true })}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'general'
              ? 'bg-[#D62E1F] text-white'
              : 'bg-[#16161A] text-[#C2C5CC] border border-[#2A2A32] hover:text-white'
          }`}
        >
          General, Security &amp; Appearance
        </button>
        <button
          type="button"
          onClick={() => setSearchParams({ tab: 'gym-config' }, { replace: true })}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'gym-config'
              ? 'bg-[#D62E1F] text-white'
              : 'bg-[#16161A] text-[#C2C5CC] border border-[#2A2A32] hover:text-white'
          }`}
        >
          Gym Profile, Branding &amp; Defaults
        </button>
      </div>

      {activeTab === 'gym-config' ? (
        <TenantConfiguration embedded />
      ) : (
        <>

      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">{error}</div>}
      {success && <div className="p-3 rounded-xl bg-green-500/10 border border-green-500/30 text-green-400 text-xs">{success}</div>}

      {/* ── APPEARANCE & THEME SECTION ── */}
      <AppearanceSettings />

      {/* ── VALUE CONFIGURATION LINK CARD ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#D62E1F]/10 border border-[#F24B3D]/30 flex items-center justify-center text-[#F24B3D]">
            <SlidersHorizontal className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase text-[#F5F5F7]">Dashboard Value Configuration</h3>
            <p className="text-xs text-[#9CA0A8]">
              Control which KPI cards, reminder lists, limits, and date windows appear on the Dashboard per branch.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate && onNavigate('/admin/settings/value-configuration')}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider cursor-pointer shrink-0"
        >
          <span>Configure Values</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── DESKTOP ATTENDANCE NOTIFICATIONS SECTION ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#2A2A32]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#D62E1F]/10 border border-[#F24B3D]/30 flex items-center justify-center text-[#F24B3D]">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold uppercase text-[#F5F5F7]">Desktop Attendance Notifications</h3>
              <p className="text-xs text-[#9CA0A8]">
                Receive real-time Windows desktop alerts when employees check in or out on eSSL X2008.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase border w-fit ${
              permissionState === 'granted'
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                : permissionState === 'denied'
                ? 'bg-red-500/10 text-red-400 border-red-500/30'
                : permissionState === 'unsupported'
                ? 'bg-[#1E1E24] text-[#9A9A9A] border-[#353535]'
                : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
            }`}
          >
            Browser Permission: {permissionState}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold text-[#F5F5F7]">Enable Desktop Notifications</div>
            <p className="text-[11px] text-[#9CA0A8]">
              {permissionState === 'unsupported'
                ? 'This browser does not support native Desktop Notifications. In-app alerts remain active.'
                : permissionState === 'denied'
                ? 'Browser permission was denied. Enable notifications in your browser site settings to receive desktop alerts. In-app toast alerts remain active.'
                : `Live socket stream is ${socketConnected ? 'connected' : 'connecting'}. Alerts appear even when viewing another browser tab.`}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {permissionState === 'default' && (
              <button
                type="button"
                onClick={requestDesktopPermission}
                className="px-4 py-2 rounded-xl bg-[#D62E1F] hover:bg-[#FF493B] text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Allow Notifications
              </button>
            )}

            <button
              type="button"
              disabled={permissionState === 'unsupported'}
              onClick={async () => {
                if (!desktopEnabled && permissionState === 'default') {
                  await requestDesktopPermission();
                } else {
                  setDesktopEnabled(!desktopEnabled);
                }
              }}
              className={`px-4 py-2 rounded-xl border text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40 ${
                desktopEnabled && permissionState === 'granted'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#1E1E24] border-[#2A2A32] text-[#9CA0A8]'
              }`}
            >
              {desktopEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        </div>
      </div>

      {/* ── PROFILE & SECURITY SECTION ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-6 space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-[#2A2A32]">
          <div className="w-10 h-10 rounded-xl bg-[#D62E1F]/10 border border-[#F24B3D]/30 flex items-center justify-center text-[#F24B3D]">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase text-[#F5F5F7]">Security &amp; Password Management</h3>
            <p className="text-xs text-[#9CA0A8]">Update your root administrator password credentials.</p>
          </div>
        </div>

        <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
          <div>
            <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">
              Current Admin Password
            </label>
            <input
              type="password"
              required
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
              className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">
                New Password (Min 8)
              </label>
              <input
                type="password"
                required
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-[#9CA0A8] mb-1">
                Confirm Password
              </label>
              <input
                type="password"
                required
                value={passwordForm.confirmPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                className="w-full bg-[#111114] border border-[#2A2A32] rounded-xl px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
              />
            </div>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider bg-[#D62E1F] hover:bg-[#FF493B] text-white cursor-pointer shadow-lg shadow-[#F24B3D]/10"
          >
            Update Admin Password
          </button>
        </form>
      </div>

      {/* ── PLATFORM TOPOLOGY & BRANCH HUBS ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-3 pb-4 border-b border-[#2A2A32]">
          <div className="w-10 h-10 rounded-xl bg-[#1E1E24] border border-[#2A2A32] flex items-center justify-center text-[#F5F5F7]">
            <Building className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase text-[#F5F5F7]">Active Branch Network Hubs</h3>
            <p className="text-xs text-[#9CA0A8]">Confirmed locations operating under single administrator scope.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {branches.map((b) => (
            <div key={b._id} className="p-3.5 rounded-xl bg-[#111114] border border-[#2A2A32] space-y-1">
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#1E1E24] text-[#F24B3D] font-bold">
                {b.code || b.city.slice(0, 3).toUpperCase()}
              </span>
              <h4 className="text-sm font-bold text-[#F5F5F7]">{b.city} Branch</h4>
              <p className="text-[11px] text-[#9CA0A8] line-clamp-1">{b.name}</p>
              <span className="text-[11px] font-mono text-green-400 block pt-1">
                {b.isActive ? 'Active Hub' : 'Inactive'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ── SYSTEM ENVIRONMENT ── */}
      <div className="bg-[#16161A] border border-[#2A2A32] rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-3 pb-4 border-b border-[#2A2A32]">
          <div className="w-10 h-10 rounded-xl bg-green-500/10 border border-green-500/30 flex items-center justify-center text-green-400">
            <Server className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase text-[#F5F5F7]">System Environment &amp; Role-Based Access</h3>
            <p className="text-xs text-[#9CA0A8]">Operating parameters for {DEFAULT_SAAS_BRAND.appName} production environment.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24]">
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">SYSTEM ROLE</span>
            <span className="font-bold text-[#F24B3D]">ADMIN (Full Multi-Branch)</span>
          </div>
          <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24]">
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">NO SUPER_ADMIN</span>
            <span className="font-bold text-green-400">Enforced</span>
          </div>
          <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24]">
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">DATABASE</span>
            <span className="font-bold text-[#F5F5F7]">MongoDB Atlas</span>
          </div>
          <div className="p-3 rounded-xl bg-[#111114] border border-[#1E1E24]">
            <span className="text-[11px] font-mono uppercase text-[#9CA0A8] block">PLATFORM VERSION</span>
            <span className="font-mono text-[#F5F5F7]">v2.1.0 (Admin Suite)</span>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
