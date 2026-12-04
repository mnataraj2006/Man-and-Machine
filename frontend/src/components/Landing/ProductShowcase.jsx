import React, { useState } from 'react';

const SIDEBAR_ITEMS = [
  { id: 'overview', icon: 'dashboard', label: 'Overview' },
  { id: 'members', icon: 'group', label: 'Members' },
  { id: 'plans', icon: 'card_membership', label: 'Plans' },
  { id: 'biometrics', icon: 'face', label: 'Biometrics' },
  { id: 'billing', icon: 'receipt_long', label: 'Billing' },
  { id: 'branches', icon: 'storefront', label: 'Branches' },
];

export default function ProductShowcase() {
  const [activeNav, setActiveNav] = useState('overview');

  return (
    <div className="relative">
      {/* Desktop Header Bar above Preview */}
      <div className="mb-3 hidden items-center justify-between px-1 lg:flex">
        <span className="font-label text-label-md-stitch text-[#62626D]">
          GymOS Control Center · Illustrative software preview
        </span>
        <span className="inline-flex items-center gap-1.5 font-label text-label-md-stitch text-[#15803D]">
          <span className="h-2 w-2 rounded-full bg-[#15803D]" />
          Biometric Terminal #01 · Online
        </span>
      </div>

      {/* Mobile Header Bar above Preview */}
      <div className="mb-3 flex items-center justify-between lg:hidden">
        <span className="font-label text-label-md-stitch text-[#62626D]">Illustrative preview</span>
        <span className="inline-flex items-center gap-1.5 font-label text-label-md-stitch text-[#14532D]">
          <span className="h-2 w-2 rounded-full bg-[#15803D]" />
          Terminal Online
        </span>
      </div>

      {/* Main Desktop Dashboard Window */}
      <div className="hidden overflow-hidden rounded-[24px] border border-[#E4DDE0] bg-white shadow-2xl lg:grid lg:grid-cols-12">
        {/* Deep Graphite Sidebar */}
        <aside className="col-span-3 flex flex-col justify-between gap-6 bg-[#19191F] p-4 text-white">
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <span className="font-headline text-title-md-stitch text-white">
                Gym<span className="text-[#FBECEF]">OS</span>
              </span>
              <span className="font-label text-label-md-stitch text-[#C8C5CE]">v2.4</span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-[8px] border border-white/15 bg-white/10 px-3 py-2">
              <div className="flex flex-col">
                <span className="font-label text-label-md-stitch text-[#C8C5CE]">Branch</span>
                <span className="font-body text-body-sm-stitch font-medium text-white">
                  Indiranagar
                </span>
              </div>
              <span className="material-symbols-outlined text-[15px] text-[#C8C5CE]" aria-hidden="true">
                unfold_more
              </span>
            </div>

            <ul className="flex flex-col gap-1" role="tablist" aria-label="Control center preview">
              {SIDEBAR_ITEMS.map((item) => {
                const isActive = activeNav === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveNav(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left transition-colors duration-150 ${
                        isActive
                          ? 'bg-[#C51D35] text-white'
                          : 'text-[#C8C5CE] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span
                        className={`font-body text-body-sm-stitch ${
                          isActive ? 'font-medium' : ''
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex items-center gap-2 rounded-[8px] border border-white/10 bg-white/5 p-2.5">
            <span className="material-symbols-outlined text-[15px] text-[#C51D35]" aria-hidden="true">
              sensors
            </span>
            <div className="flex flex-col">
              <span className="font-label text-label-md-stitch text-white">2 Devices Synced</span>
              <span className="font-body text-body-sm-stitch text-[#C8C5CE]">Gate A &amp; Studio</span>
            </div>
          </div>
        </aside>

        {/* Dashboard Main Workspace */}
        <div className="col-span-9 flex flex-col gap-4 bg-[#F9F7F4] p-5">
          {/* Top Metric Row */}
          <div className="grid grid-cols-4 gap-3">
            <div className="flex flex-col gap-1 rounded-[12px] border border-[#E4DDE0] bg-white p-3">
              <span className="font-label text-label-md-stitch text-[#62626D]">Active members</span>
              <span className="font-headline text-headline-sm-stitch text-[#19191F] tabular-nums">
                1,284
              </span>
              <span className="font-body text-body-sm-stitch text-[#15803D] tabular-nums">
                +6.4% mo
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-[12px] border border-[#E4DDE0] bg-white p-3">
              <span className="font-label text-label-md-stitch text-[#62626D]">Monthly revenue</span>
              <span className="font-headline text-headline-sm-stitch text-[#19191F] tabular-nums">
                ₹6,42,800
              </span>
              <span className="font-body text-body-sm-stitch text-[#15803D] tabular-nums">
                +12.1% mo
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-[12px] border border-[#E4DDE0] bg-white p-3">
              <span className="font-label text-label-md-stitch text-[#62626D]">
                Today&apos;s attendance
              </span>
              <span className="font-headline text-headline-sm-stitch text-[#19191F] tabular-nums">
                318
              </span>
              <span className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
                Peak 07:30 AM
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-[12px] border border-[#C51D35]/25 bg-[#FBECEF] p-3">
              <span className="font-label text-label-md-stitch text-[#680013]">Renewals due</span>
              <span className="font-headline text-headline-sm-stitch text-[#C51D35] tabular-nums">
                42
              </span>
              <span className="font-body text-body-sm-stitch text-[#680013]">Next 7 days</span>
            </div>
          </div>

          {activeNav === 'overview' && (
            <>
              {/* Charts Row */}
              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-7 flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-title text-title-md-stitch text-[#19191F]">
                      Revenue trend (INR)
                    </span>
                    <span className="font-label text-label-md-stitch text-[#62626D] tabular-nums">
                      Apr – Sep
                    </span>
                  </div>
                  <svg viewBox="0 0 280 92" className="h-24 w-full" aria-label="Revenue trend line chart">
                    <defs>
                      <linearGradient id="stitchRevFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#C51D35" stopOpacity="0.18" />
                        <stop offset="100%" stopColor="#C51D35" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <line x1="0" y1="22" x2="280" y2="22" stroke="#E4DDE0" strokeDasharray="3 3" />
                    <line x1="0" y1="52" x2="280" y2="52" stroke="#E4DDE0" strokeDasharray="3 3" />
                    <line x1="0" y1="80" x2="280" y2="80" stroke="#E4DDE0" />
                    <path
                      d="M12 68 L62 58 L112 62 L162 42 L212 30 L264 16 L264 80 L12 80 Z"
                      fill="url(#stitchRevFill)"
                    />
                    <path
                      d="M12 68 L62 58 L112 62 L162 42 L212 30 L264 16"
                      fill="none"
                      stroke="#C51D35"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="12" cy="68" r="3" fill="#C51D35" />
                    <circle cx="62" cy="58" r="3" fill="#C51D35" />
                    <circle cx="112" cy="62" r="3" fill="#C51D35" />
                    <circle cx="162" cy="42" r="3" fill="#C51D35" />
                    <circle cx="212" cy="30" r="3" fill="#C51D35" />
                    <circle cx="264" cy="16" r="4" fill="#FFFFFF" stroke="#C51D35" strokeWidth="2.5" />
                  </svg>
                </div>

                <div className="col-span-5 flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-title text-title-md-stitch text-[#19191F]">
                      Attendance
                    </span>
                    <span className="font-label text-label-md-stitch text-[#62626D]">Hourly</span>
                  </div>
                  <div className="flex h-24 items-end justify-between gap-1.5 pt-2">
                    <div className="h-7 flex-1 rounded-t-sm bg-[#E4DDE0]" />
                    <div className="h-16 flex-1 rounded-t-sm bg-[#C51D35]" />
                    <div className="h-20 flex-1 rounded-t-sm bg-[#C51D35]" />
                    <div className="h-12 flex-1 rounded-t-sm bg-[#19191F]" />
                    <div className="h-8 flex-1 rounded-t-sm bg-[#E4DDE0]" />
                    <div className="h-14 flex-1 rounded-t-sm bg-[#19191F]" />
                    <div className="h-16 flex-1 rounded-t-sm bg-[#C51D35]" />
                  </div>
                </div>
              </div>

              {/* Recent Member Activity */}
              <div className="flex flex-col gap-2.5 rounded-[12px] border border-[#E4DDE0] bg-white p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-title text-title-md-stitch text-[#19191F]">
                    Recent member activity
                  </span>
                  <span className="font-label text-label-md-stitch text-[#C51D35]">Live feed</span>
                </div>
                <div className="divide-y divide-[#E4DDE0]">
                  <div className="flex items-center justify-between gap-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FBECEF] font-label text-label-md-stitch text-[#C51D35]">
                        AM
                      </span>
                      <span className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                        Aarav Mehta
                      </span>
                    </div>
                    <span className="font-body text-body-sm-stitch text-[#62626D]">Biometric Gate A</span>
                    <span className="font-body text-body-sm-stitch text-[#15803D] tabular-nums">
                      07:14 AM
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E4DDE0] bg-[#F9F7F4] font-label text-label-md-stitch text-[#19191F]">
                        PN
                      </span>
                      <span className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                        Priya Nair
                      </span>
                    </div>
                    <span className="font-body text-body-sm-stitch text-[#62626D]">
                      Annual Pro Renewed
                    </span>
                    <span className="font-body text-body-sm-stitch font-medium text-[#19191F] tabular-nums">
                      ₹18,500
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E4DDE0] bg-[#F9F7F4] font-label text-label-md-stitch text-[#19191F]">
                        RK
                      </span>
                      <span className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                        Rohan Kulkarni
                      </span>
                    </div>
                    <span className="font-body text-body-sm-stitch text-[#62626D]">UPI Invoice Paid</span>
                    <span className="font-body text-body-sm-stitch font-medium text-[#19191F] tabular-nums">
                      ₹4,200
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {activeNav !== 'overview' && (
            <div className="flex flex-col gap-3 rounded-[12px] border border-[#E4DDE0] bg-white p-4">
              <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-3">
                <span className="font-title text-title-md-stitch capitalize text-[#19191F]">
                  {activeNav} workspace module
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNav('overview')}
                  className="font-label text-label-md-stitch text-[#C51D35] hover:underline"
                >
                  Back to Overview
                </button>
              </div>
              <div className="divide-y divide-[#E4DDE0]">
                {activeNav === 'members' && (
                  <>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Vikramaditya Rao · GYM-4092</span>
                      <span className="rounded bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                        Active · Annual Pro
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Ananya Sharma · GYM-4118</span>
                      <span className="rounded bg-[#FBECEF] px-2 py-0.5 text-[11px] font-semibold text-[#C51D35]">
                        Expiring in 4d
                      </span>
                    </div>
                  </>
                )}
                {activeNav === 'plans' && (
                  <>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Annual Pro (12 Months)</span>
                      <span className="font-semibold tabular-nums text-[#19191F]">₹18,500</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Quarterly Core (3 Months)</span>
                      <span className="font-semibold tabular-nums text-[#19191F]">₹6,200</span>
                    </div>
                  </>
                )}
                {activeNav === 'biometrics' && (
                  <>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Gate A Facial Terminal</span>
                      <span className="text-[12px] font-semibold text-[#15803D]">Synced · Online</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Studio Entrance Terminal</span>
                      <span className="text-[12px] font-semibold text-[#15803D]">Synced · Online</span>
                    </div>
                  </>
                )}
                {activeNav === 'billing' && (
                  <>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">#GYM-2048 · Rohan Kulkarni (UPI)</span>
                      <span className="font-semibold tabular-nums text-[#15803D]">₹4,200 Paid</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">#GYM-2047 · Priya Nair (Card)</span>
                      <span className="font-semibold tabular-nums text-[#15803D]">₹18,500 Paid</span>
                    </div>
                  </>
                )}
                {activeNav === 'branches' && (
                  <>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
                      <span className="font-medium text-[#19191F]">Indiranagar Flagship</span>
                      <span className="tabular-nums text-[#62626D]">612 members · ₹3,24,500</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-[13px]">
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

      {/* Desktop 3 Floating Cards below dashboard */}
      <div className="mt-4 hidden grid-cols-3 gap-3 lg:grid">
        <div className="flex items-center gap-2.5 rounded-[12px] border border-[#E4DDE0] bg-white px-3.5 py-2.5 shadow-md">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#DCFCE7] text-[#14532D]">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              verified_user
            </span>
          </span>
          <div className="flex flex-col">
            <span className="font-label text-label-md-stitch text-[#19191F]">
              Biometric check-in successful
            </span>
            <span className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
              Aarav Mehta · 07:14 AM
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-[12px] border border-[#E4DDE0] bg-white px-3.5 py-2.5 shadow-md">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#FBECEF] text-[#C51D35]">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              autorenew
            </span>
          </span>
          <div className="flex flex-col">
            <span className="font-label text-label-md-stitch text-[#19191F]">
              Membership renewed
            </span>
            <span className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
              12-Month Pro · ₹18,500
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-[12px] border border-[#E4DDE0] bg-white px-3.5 py-2.5 shadow-md">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#19191F] text-white">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              payments
            </span>
          </span>
          <div className="flex flex-col">
            <span className="font-label text-label-md-stitch text-[#19191F]">Payment received</span>
            <span className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
              UPI · ₹4,200 · #GYM-2048
            </span>
          </div>
        </div>
      </div>

      {/* Mobile Dashboard Preview */}
      <div className="flex flex-col gap-3 lg:hidden">
        <div className="flex flex-col overflow-hidden rounded-[16px] border border-[#E4DDE0] bg-white shadow-lg">
          <div className="flex items-center justify-between bg-[#19191F] px-4 py-3 text-white">
            <span className="font-headline text-title-md-stitch">
              Gym<span className="text-[#FBECEF]">OS</span>
            </span>
            <span className="rounded bg-white/10 px-2.5 py-1 font-label text-label-md-stitch">
              Indiranagar
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 bg-[#F9F7F4] p-4">
            <div className="rounded border border-[#E4DDE0] bg-white p-3">
              <span className="font-label text-label-md-stitch text-[#62626D]">Active members</span>
              <p className="font-headline text-headline-sm-stitch text-[#19191F] tabular-nums">
                1,284
              </p>
            </div>
            <div className="rounded border border-[#E4DDE0] bg-white p-3">
              <span className="font-label text-label-md-stitch text-[#62626D]">Monthly revenue</span>
              <p className="font-headline text-headline-sm-stitch text-[#19191F] tabular-nums">
                ₹6,42,800
              </p>
            </div>
            <div className="rounded border border-[#E4DDE0] bg-white p-3">
              <span className="font-label text-label-md-stitch text-[#62626D]">Attendance</span>
              <p className="font-headline text-headline-sm-stitch text-[#19191F] tabular-nums">
                318 today
              </p>
            </div>
            <div className="rounded border border-[#C51D35]/25 bg-[#FBECEF] p-3">
              <span className="font-label text-label-md-stitch text-[#680013]">Renewals</span>
              <p className="font-headline text-headline-sm-stitch text-[#C51D35] tabular-nums">
                42 due
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 bg-[#F9F7F4] px-4 pb-4">
            <div className="rounded border border-[#E4DDE0] bg-white p-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-title text-title-md-stitch text-[#19191F]">
                  Revenue trend (INR)
                </span>
                <span className="font-label text-label-md-stitch text-[#15803D] tabular-nums">
                  +12.1%
                </span>
              </div>
              <svg viewBox="0 0 280 64" className="h-14 w-full" aria-label="Revenue trend chart">
                <path
                  d="M8 52 L60 44 L112 46 L164 30 L216 22 L272 10"
                  fill="none"
                  stroke="#C51D35"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="272" cy="10" r="3.5" fill="#FFFFFF" stroke="#C51D35" strokeWidth="2" />
              </svg>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between rounded-[12px] border border-[#E4DDE0] bg-white px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-[#15803D]" aria-hidden="true">
                verified_user
              </span>
              <span className="font-label text-label-md-stitch text-[#19191F]">
                Biometric check-in successful
              </span>
            </div>
            <span className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">07:14 AM</span>
          </div>
          <div className="flex items-center justify-between rounded-[12px] border border-[#E4DDE0] bg-white px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-[#C51D35]" aria-hidden="true">
                payments
              </span>
              <span className="font-label text-label-md-stitch text-[#19191F]">Payment received</span>
            </div>
            <span className="font-body text-body-sm-stitch font-medium text-[#19191F] tabular-nums">
              ₹4,200
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
