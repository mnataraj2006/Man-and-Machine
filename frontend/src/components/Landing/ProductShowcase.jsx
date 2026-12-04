import React, { useState } from 'react';
import {
  Activity,
  CreditCard,
  Fingerprint,
  TrendingUp,
  Users,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

const TABS = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'finance', label: 'Finance', icon: CreditCard },
  { id: 'attendance', label: 'Attendance', icon: Fingerprint },
];

const REVENUE_BARS = [
  { month: 'Jan', pct: 56, val: '₹3.2L' },
  { month: 'Feb', pct: 64, val: '₹3.6L' },
  { month: 'Mar', pct: 72, val: '₹4.1L' },
  { month: 'Apr', pct: 68, val: '₹3.9L' },
  { month: 'May', pct: 84, val: '₹4.8L' },
  { month: 'Jun', pct: 95, val: '₹5.4L' },
];

const SAMPLE_MEMBERS = [
  { name: 'Rohan Sharma', plan: 'Annual Strength + PT', branch: 'Indiranagar', status: 'Active', tone: 'green' },
  { name: 'Ananya Verma', plan: 'Quarterly Core', branch: 'Koramangala', status: 'Expiring in 4d', tone: 'amber' },
  { name: 'Karthik Nair', plan: 'Monthly Pro', branch: 'Indiranagar', status: 'Active', tone: 'green' },
  { name: 'Meera Iyer', plan: 'Half-Yearly Fit', branch: 'HSR Layout', status: 'Frozen', tone: 'neutral' },
];

const SAMPLE_INVOICES = [
  { id: 'INV-2048', member: 'Rohan Sharma', mode: 'UPI • GST 18%', amount: '₹18,500', status: 'Paid' },
  { id: 'INV-2047', member: 'Siddharth Rao', mode: 'Card • GST 18%', amount: '₹6,400', status: 'Paid' },
  { id: 'INV-2046', member: 'Ananya Verma', mode: 'Balance Due', amount: '₹2,100', status: 'Pending' },
];

const SAMPLE_LOGS = [
  { name: 'Rohan Sharma', terminal: 'ADMS-Main-01', time: '06:42 AM', access: 'Verified', ok: true },
  { name: 'Priya Menon', terminal: 'ADMS-Main-01', time: '06:49 AM', access: 'Verified', ok: true },
  { name: 'Vikram Joshi', terminal: 'ADMS-Turnstile-02', time: '07:03 AM', access: 'Blocked (Expired)', ok: false },
];

export default function ProductShowcase() {
  const [activeTab, setActiveTab] = useState('overview');

  return (
    <div className="relative">
      <div className="gl-shadow-showcase overflow-hidden rounded-2xl border border-[#E4DDE0] bg-white">
        {/* Top app chrome bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4DDE0] bg-[#F9F7F4] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E4DDE0]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E4DDE0]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E4DDE0]" />
            </div>
            <span className="text-xs font-semibold text-[#19191F]">GymOS Workspace</span>
          </div>
          <span className="rounded-full border border-[#E4DDE0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#62626D]">
            Sample preview
          </span>
        </div>

        {/* Interactive workspace tabs */}
        <div
          className="flex flex-wrap gap-1.5 border-b border-[#E4DDE0] bg-white px-4 py-2.5"
          role="tablist"
          aria-label="Workspace preview views"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#FBECEF] text-[#C51D35]'
                    : 'text-[#62626D] hover:bg-[#F3EFEB] hover:text-[#19191F]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Workspace content area */}
        <div className="p-4 sm:p-5">
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] font-medium text-[#62626D]">Active Members</p>
                  <p className="mt-1 text-lg font-bold text-[#19191F]">842</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#15803D]">+18 this week</p>
                </div>
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] font-medium text-[#62626D]">Monthly Revenue</p>
                  <p className="mt-1 text-lg font-bold text-[#19191F]">₹5.42L</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#C51D35]">94% collected</p>
                </div>
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] font-medium text-[#62626D]">Check-ins Today</p>
                  <p className="mt-1 text-lg font-bold text-[#19191F]">214</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#62626D]">3 ADMS terminals</p>
                </div>
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] font-medium text-[#62626D]">Renewals Due</p>
                  <p className="mt-1 text-lg font-bold text-[#19191F]">27</p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#B45309]">Next 7 days</p>
                </div>
              </div>

              {/* Revenue bar chart */}
              <div className="rounded-xl border border-[#E4DDE0] bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-[#19191F]">Monthly Collections Trend</p>
                    <p className="text-[11px] text-[#62626D]">All branches • INR</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FBECEF] px-2.5 py-0.5 text-[11px] font-semibold text-[#C51D35]">
                    <TrendingUp className="h-3 w-3" />
                    Steady growth
                  </span>
                </div>
                <div className="grid h-32 grid-cols-6 items-end gap-2.5 pt-2">
                  {REVENUE_BARS.map((bar, idx) => (
                    <div key={bar.month} className="flex h-full flex-col items-center justify-end gap-1.5">
                      <span className="gl-mono text-[10px] font-medium text-[#62626D]">{bar.val}</span>
                      <div className="flex w-full flex-1 items-end rounded-t-md bg-[#F3EFEB] p-0.5">
                        <div
                          className={`w-full rounded-t-sm transition-all ${
                            idx === REVENUE_BARS.length - 1 ? 'bg-[#C51D35]' : 'bg-[#E89AA5]'
                          }`}
                          style={{ height: `${bar.pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-medium text-[#62626D]">{bar.month}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'members' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#19191F]">Member Directory</p>
                <span className="text-[11px] text-[#62626D]">Showing 4 of 842</span>
              </div>
              <div className="divide-y divide-[#E4DDE0] rounded-xl border border-[#E4DDE0]">
                {SAMPLE_MEMBERS.map((m) => (
                  <div key={m.name} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-[#19191F]">{m.name}</p>
                      <p className="text-[11px] text-[#62626D]">
                        {m.plan} • {m.branch}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        m.tone === 'green'
                          ? 'bg-[#DCFCE7] text-[#166534]'
                          : m.tone === 'amber'
                            ? 'bg-[#FEF3C7] text-[#92400E]'
                            : 'bg-[#F3EFEB] text-[#62626D]'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'finance' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] text-[#62626D]">Collected</p>
                  <p className="mt-0.5 text-sm font-bold text-[#19191F]">₹5,42,000</p>
                </div>
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] text-[#62626D]">Pending Dues</p>
                  <p className="mt-0.5 text-sm font-bold text-[#C51D35]">₹18,400</p>
                </div>
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <p className="text-[11px] text-[#62626D]">Expenses</p>
                  <p className="mt-0.5 text-sm font-bold text-[#19191F]">₹1,12,000</p>
                </div>
              </div>
              <div className="divide-y divide-[#E4DDE0] rounded-xl border border-[#E4DDE0]">
                {SAMPLE_INVOICES.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-[#19191F]">
                        <span className="gl-mono text-[#62626D]">{inv.id}</span> • {inv.member}
                      </p>
                      <p className="text-[11px] text-[#62626D]">{inv.mode}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-bold text-[#19191F]">{inv.amount}</p>
                      <p
                        className={`text-[11px] font-semibold ${
                          inv.status === 'Paid' ? 'text-[#15803D]' : 'text-[#C51D35]'
                        }`}
                      >
                        {inv.status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'attendance' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#19191F]">Live ADMS Biometric Feed</p>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                  Terminals synced
                </span>
              </div>
              <div className="divide-y divide-[#E4DDE0] rounded-xl border border-[#E4DDE0]">
                {SAMPLE_LOGS.map((log) => (
                  <div key={`${log.name}-${log.time}`} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5">
                      {log.ok ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0 text-[#C51D35]" />
                      )}
                      <div>
                        <p className="text-xs font-semibold text-[#19191F]">{log.name}</p>
                        <p className="gl-mono text-[11px] text-[#62626D]">{log.terminal}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={`text-[11px] font-semibold ${log.ok ? 'text-[#15803D]' : 'text-[#C51D35]'}`}>
                        {log.access}
                      </p>
                      <p className="text-[11px] text-[#62626D]">{log.time}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subtle floating biometric check-in notification */}
      <div className="gl-shadow-float mt-3 flex items-center gap-3 rounded-xl border border-[#E4DDE0] bg-white px-4 py-3 sm:absolute sm:-bottom-5 sm:-left-6 sm:mt-0 sm:max-w-xs">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FBECEF] text-[#C51D35]">
          <Fingerprint className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#19191F]">Biometric check-in verified</p>
          <p className="truncate text-[11px] text-[#62626D]">Active plan validated • ADMS-01</p>
        </div>
      </div>
    </div>
  );
}
