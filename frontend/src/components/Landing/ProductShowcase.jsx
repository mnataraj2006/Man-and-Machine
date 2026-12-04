import React, { useState } from 'react';
import {
  Building2,
  ChevronsUpDown,
  CreditCard,
  LayoutDashboard,
  Radio,
  Receipt,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';

const SIDEBAR_ITEMS = [
  { id: 'overview', icon: LayoutDashboard, label: 'Overview' },
  { id: 'members', icon: Users, label: 'Members' },
  { id: 'plans', icon: CreditCard, label: 'Plans' },
  { id: 'biometrics', icon: ScanFace, label: 'Biometrics' },
  { id: 'billing', icon: Receipt, label: 'Billing' },
  { id: 'branches', icon: Building2, label: 'Branches' },
];

export default function ProductShowcase() {
  const [activeNav, setActiveNav] = useState('overview');

  return (
    <div>
      {/* Header Bar above Preview */}
      <div className="mb-2.5 hidden items-center justify-between px-0.5 lg:flex">
        <span className="gl-label text-[#62626D]">
          GymOS Control Center · Illustrative software preview
        </span>
        <span className="gl-label inline-flex items-center gap-1.5 text-[#15803D]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
          Biometric Terminal #01 · Online
        </span>
      </div>

      <div className="mb-2.5 flex items-center justify-between lg:hidden">
        <span className="gl-label text-[#62626D]">Illustrative preview</span>
        <span className="gl-label inline-flex items-center gap-1.5 text-[#14532D]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
          Terminal Online
        </span>
      </div>

      {/* Desktop Control Center Window */}
      <div className="gl-preview-frame hidden overflow-hidden bg-white lg:grid lg:grid-cols-12">
        <aside className="col-span-3 flex flex-col justify-between gap-6 bg-[#19191F] p-4 text-white">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-semibold text-white">
                Gym<span className="text-[#FBECEF]">OS</span>
              </span>
              <span className="text-[11px] font-medium text-[#C8C5CE]">v2.4</span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-[6px] border border-white/15 bg-white/10 px-2.5 py-2">
              <div className="flex flex-col">
                <span className="text-[10px] font-medium text-[#C8C5CE]">Branch</span>
                <span className="text-[12px] font-medium text-white">Indiranagar</span>
              </div>
              <ChevronsUpDown className="h-3.5 w-3.5 text-[#C8C5CE]" strokeWidth={1.75} />
            </div>

            <ul className="flex flex-col gap-0.5" role="tablist" aria-label="Control center preview">
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveNav(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] transition-colors duration-150 ${
                        isActive
                          ? 'bg-[#C51D35] font-medium text-white'
                          : 'text-[#C8C5CE] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span>{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex items-center gap-2 rounded-[6px] border border-white/10 bg-white/5 p-2.5">
            <Radio className="h-3.5 w-3.5 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-white">2 Devices Synced</span>
              <span className="text-[11px] text-[#C8C5CE]">Gate A &amp; Studio</span>
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="col-span-9 flex flex-col gap-3.5 bg-[#F9F7F4] p-4">
          <div className="grid grid-cols-4 gap-3">
            <div className="flex flex-col gap-1 rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <span className="text-[11px] font-medium text-[#62626D]">Active members</span>
              <span className="text-[18px] font-semibold text-[#19191F] tabular-nums">1,284</span>
              <span className="text-[11px] font-medium text-[#15803D] tabular-nums">+6.4% mo</span>
            </div>
            <div className="flex flex-col gap-1 rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <span className="text-[11px] font-medium text-[#62626D]">Monthly revenue</span>
              <span className="text-[18px] font-semibold text-[#19191F] tabular-nums">₹6,42,800</span>
              <span className="text-[11px] font-medium text-[#15803D] tabular-nums">+12.1% mo</span>
            </div>
            <div className="flex flex-col gap-1 rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <span className="text-[11px] font-medium text-[#62626D]">Today&apos;s attendance</span>
              <span className="text-[18px] font-semibold text-[#19191F] tabular-nums">318</span>
              <span className="text-[11px] text-[#62626D] tabular-nums">Peak 07:30 AM</span>
            </div>
            <div className="flex flex-col gap-1 rounded-[6px] border border-[#C51D35]/25 bg-[#FBECEF] p-3">
              <span className="text-[11px] font-medium text-[#680013]">Renewals due</span>
              <span className="text-[18px] font-semibold text-[#C51D35] tabular-nums">42</span>
              <span className="text-[11px] text-[#680013]">Next 7 days</span>
            </div>
          </div>

          {activeNav === 'overview' && (
            <>
              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-7 flex flex-col gap-2 rounded-[6px] border border-[#E4DDE0] bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#19191F]">
                      Revenue trend (INR)
                    </span>
                    <span className="text-[11px] font-medium text-[#62626D] tabular-nums">
                      Apr – Sep
                    </span>
                  </div>
                  <svg viewBox="0 0 280 92" className="h-24 w-full" aria-label="Revenue trend line chart">
                    <defs>
                      <linearGradient id="glRevFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#C51D35" stopOpacity="0.14" />
                        <stop offset="100%" stopColor="#C51D35" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <line x1="0" y1="22" x2="280" y2="22" stroke="#E4DDE0" strokeDasharray="3 3" />
                    <line x1="0" y1="52" x2="280" y2="52" stroke="#E4DDE0" strokeDasharray="3 3" />
                    <line x1="0" y1="80" x2="280" y2="80" stroke="#E4DDE0" />
                    <path
                      d="M12 68 L62 58 L112 62 L162 42 L212 30 L264 16 L264 80 L12 80 Z"
                      fill="url(#glRevFill)"
                    />
                    <path
                      d="M12 68 L62 58 L112 62 L162 42 L212 30 L264 16"
                      fill="none"
                      stroke="#C51D35"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="12" cy="68" r="2.5" fill="#C51D35" />
                    <circle cx="62" cy="58" r="2.5" fill="#C51D35" />
                    <circle cx="112" cy="62" r="2.5" fill="#C51D35" />
                    <circle cx="162" cy="42" r="2.5" fill="#C51D35" />
                    <circle cx="212" cy="30" r="2.5" fill="#C51D35" />
                    <circle cx="264" cy="16" r="3.5" fill="#FFFFFF" stroke="#C51D35" strokeWidth="2" />
                  </svg>
                </div>

                <div className="col-span-5 flex flex-col gap-2 rounded-[6px] border border-[#E4DDE0] bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#19191F]">Attendance</span>
                    <span className="text-[11px] font-medium text-[#62626D]">Hourly</span>
                  </div>
                  <div className="flex h-24 items-end justify-between gap-1.5 pt-2">
                    <div className="h-7 flex-1 rounded-t-[2px] bg-[#E4DDE0]" />
                    <div className="h-16 flex-1 rounded-t-[2px] bg-[#C51D35]" />
                    <div className="h-20 flex-1 rounded-t-[2px] bg-[#C51D35]" />
                    <div className="h-12 flex-1 rounded-t-[2px] bg-[#19191F]" />
                    <div className="h-8 flex-1 rounded-t-[2px] bg-[#E4DDE0]" />
                    <div className="h-14 flex-1 rounded-t-[2px] bg-[#19191F]" />
                    <div className="h-16 flex-1 rounded-t-[2px] bg-[#C51D35]" />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 rounded-[6px] border border-[#E4DDE0] bg-white p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#19191F]">
                    Recent member activity
                  </span>
                  <span className="text-[11px] font-medium text-[#C51D35]">Live feed</span>
                </div>
                <div className="divide-y divide-[#E4DDE0]">
                  <div className="flex items-center justify-between gap-3 py-2 text-[12px]">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FBECEF] text-[10px] font-semibold text-[#C51D35]">
                        AM
                      </span>
                      <span className="font-medium text-[#19191F]">Aarav Mehta</span>
                    </div>
                    <span className="text-[#62626D]">Biometric Gate A</span>
                    <span className="text-[#15803D] tabular-nums">07:14 AM</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2 text-[12px]">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#E4DDE0] bg-[#F9F7F4] text-[10px] font-semibold text-[#19191F]">
                        PN
                      </span>
                      <span className="font-medium text-[#19191F]">Priya Nair</span>
                    </div>
                    <span className="text-[#62626D]">Annual Pro Renewed</span>
                    <span className="font-medium text-[#19191F] tabular-nums">₹18,500</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2 text-[12px]">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#E4DDE0] bg-[#F9F7F4] text-[10px] font-semibold text-[#19191F]">
                        RK
                      </span>
                      <span className="font-medium text-[#19191F]">Rohan Kulkarni</span>
                    </div>
                    <span className="text-[#62626D]">UPI Invoice Paid</span>
                    <span className="font-medium text-[#19191F] tabular-nums">₹4,200</span>
                  </div>
                </div>
              </div>
            </>
          )}

          {activeNav !== 'overview' && (
            <div className="flex flex-col gap-3 rounded-[6px] border border-[#E4DDE0] bg-white p-4">
              <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-2.5">
                <span className="text-[13px] font-semibold capitalize text-[#19191F]">
                  {activeNav} workspace module
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNav('overview')}
                  className="text-[12px] font-medium text-[#C51D35] hover:underline"
                >
                  Back to Overview
                </button>
              </div>
              <div className="divide-y divide-[#E4DDE0] text-[12px]">
                {activeNav === 'members' && (
                  <>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Vikramaditya Rao · GYM-4092</span>
                      <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                        Active · Annual Pro
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Ananya Sharma · GYM-4118</span>
                      <span className="rounded-[4px] bg-[#FBECEF] px-2 py-0.5 text-[11px] font-medium text-[#C51D35]">
                        Expiring in 4d
                      </span>
                    </div>
                  </>
                )}
                {activeNav === 'plans' && (
                  <>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Annual Pro (12 Months)</span>
                      <span className="font-semibold tabular-nums text-[#19191F]">₹18,500</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Quarterly Core (3 Months)</span>
                      <span className="font-semibold tabular-nums text-[#19191F]">₹6,200</span>
                    </div>
                  </>
                )}
                {activeNav === 'biometrics' && (
                  <>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Gate A Facial Terminal</span>
                      <span className="font-medium text-[#15803D]">Synced · Online</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Studio Entrance Terminal</span>
                      <span className="font-medium text-[#15803D]">Synced · Online</span>
                    </div>
                  </>
                )}
                {activeNav === 'billing' && (
                  <>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">#GYM-2048 · Rohan Kulkarni (UPI)</span>
                      <span className="font-semibold tabular-nums text-[#15803D]">₹4,200 Paid</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">#GYM-2047 · Priya Nair (Card)</span>
                      <span className="font-semibold tabular-nums text-[#15803D]">₹18,500 Paid</span>
                    </div>
                  </>
                )}
                {activeNav === 'branches' && (
                  <>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Indiranagar Flagship</span>
                      <span className="tabular-nums text-[#62626D]">612 members · ₹3,24,500</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="font-medium text-[#19191F]">Koramangala Studio</span>
                      <span className="tabular-nums text-[#62626D]">418 members · ₹2,18,000</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Integrated 3-column operational event bar (replaces floating shadow pills) */}
      <div className="mt-3 hidden grid-cols-3 divide-x divide-[#E4DDE0] rounded-[8px] border border-[#E4DDE0] bg-white lg:grid">
        <div className="flex items-center gap-2.5 px-3.5 py-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" strokeWidth={1.75} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-medium text-[#19191F]">
              Biometric check-in verified
            </p>
            <p className="truncate text-[11px] text-[#62626D] tabular-nums">
              Aarav Mehta · 07:14 AM
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 px-3.5 py-2.5">
          <RefreshCw className="h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-medium text-[#19191F]">Membership renewed</p>
            <p className="truncate text-[11px] text-[#62626D] tabular-nums">
              12-Month Pro · ₹18,500
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 px-3.5 py-2.5">
          <Wallet className="h-4 w-4 shrink-0 text-[#19191F]" strokeWidth={1.75} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-medium text-[#19191F]">Payment received</p>
            <p className="truncate text-[11px] text-[#62626D] tabular-nums">
              UPI · ₹4,200 · #GYM-2048
            </p>
          </div>
        </div>
      </div>

      {/* Mobile Dashboard Preview */}
      <div className="flex flex-col gap-3 lg:hidden">
        <div className="gl-preview-frame flex flex-col overflow-hidden bg-white">
          <div className="flex items-center justify-between bg-[#19191F] px-4 py-3 text-white">
            <span className="text-[14px] font-semibold">
              Gym<span className="text-[#FBECEF]">OS</span>
            </span>
            <span className="rounded-[4px] bg-white/10 px-2 py-0.5 text-[11px] font-medium">
              Indiranagar
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 bg-[#F9F7F4] p-3.5">
            <div className="rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <span className="text-[11px] font-medium text-[#62626D]">Active members</span>
              <p className="mt-0.5 text-[18px] font-semibold text-[#19191F] tabular-nums">1,284</p>
            </div>
            <div className="rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <span className="text-[11px] font-medium text-[#62626D]">Monthly revenue</span>
              <p className="mt-0.5 text-[18px] font-semibold text-[#19191F] tabular-nums">
                ₹6,42,800
              </p>
            </div>
            <div className="rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <span className="text-[11px] font-medium text-[#62626D]">Attendance</span>
              <p className="mt-0.5 text-[18px] font-semibold text-[#19191F] tabular-nums">
                318 today
              </p>
            </div>
            <div className="rounded-[6px] border border-[#C51D35]/25 bg-[#FBECEF] p-3">
              <span className="text-[11px] font-medium text-[#680013]">Renewals</span>
              <p className="mt-0.5 text-[18px] font-semibold text-[#C51D35] tabular-nums">42 due</p>
            </div>
          </div>

          <div className="bg-[#F9F7F4] px-3.5 pb-3.5">
            <div className="rounded-[6px] border border-[#E4DDE0] bg-white p-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#19191F]">
                  Revenue trend (INR)
                </span>
                <span className="text-[11px] font-medium text-[#15803D] tabular-nums">+12.1%</span>
              </div>
              <svg viewBox="0 0 280 64" className="h-14 w-full" aria-label="Revenue trend chart">
                <path
                  d="M8 52 L60 44 L112 46 L164 30 L216 22 L272 10"
                  fill="none"
                  stroke="#C51D35"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <circle cx="272" cy="10" r="3" fill="#FFFFFF" stroke="#C51D35" strokeWidth="2" />
              </svg>
            </div>
          </div>
        </div>

        <div className="divide-y divide-[#E4DDE0] rounded-[8px] border border-[#E4DDE0] bg-white">
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#15803D]" strokeWidth={1.75} />
              <span className="text-[12px] font-medium text-[#19191F]">
                Biometric check-in verified
              </span>
            </div>
            <span className="text-[12px] text-[#62626D] tabular-nums">07:14 AM</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-[#C51D35]" strokeWidth={1.75} />
              <span className="text-[12px] font-medium text-[#19191F]">Payment received</span>
            </div>
            <span className="text-[12px] font-medium text-[#19191F] tabular-nums">₹4,200</span>
          </div>
        </div>
      </div>
    </div>
  );
}
