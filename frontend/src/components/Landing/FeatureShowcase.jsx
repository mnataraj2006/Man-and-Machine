import React from 'react';

export default function FeatureShowcase() {
  return (
    <section id="features" className="gl-section bg-[#F9F7F4]">
      <div className="gl-container flex flex-col gap-10 lg:gap-12">
        <div className="flex max-w-2xl flex-col gap-3">
          <h2 className="gl-h2 text-balance text-[#19191F]">
            One platform. Everything your gym needs.
          </h2>
          <p className="gl-lead text-pretty text-[#62626D]">
            Replace disconnected tools and manual processes with one unified operating system built
            specifically for gym businesses.
          </p>
        </div>

        {/* Desktop Bento Grid */}
        <div className="hidden grid-cols-12 items-stretch gap-6 lg:grid">
          {/* 1. Member Management */}
          <article className="gl-card col-span-7 flex flex-col justify-between gap-6 bg-white p-7">
            <header className="flex flex-col gap-2">
              <span className="gl-kicker">Member management</span>
              <h3 className="gl-h3 text-[#19191F]">Complete member records at a glance</h3>
              <p className="gl-body max-w-xl text-[#62626D]">
                Keep every member profile, active plan, renewal schedule, payment history, and
                attendance streak organized in a single timeline.
              </p>
            </header>

            <div className="flex flex-col gap-4 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
              <div className="flex items-center justify-between gap-4 border-b border-[#E4DDE0] pb-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#19191F] text-[13px] font-semibold text-white">
                    VR
                  </span>
                  <div>
                    <p className="text-[14px] font-semibold text-[#19191F]">Vikramaditya Rao</p>
                    <p className="gl-body-sm text-[#62626D]">
                      Member ID: GYM-4092 · Indiranagar Flagship
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#DCFCE7] px-2.5 py-1 text-[11px] font-medium text-[#14532D]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                  Active · Annual Pro
                </span>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <p className="gl-label text-[#62626D]">Next renewal</p>
                  <p className="mt-0.5 text-[14px] font-semibold text-[#19191F] tabular-nums">
                    14 Nov 2026
                  </p>
                </div>
                <div>
                  <p className="gl-label text-[#62626D]">Last payment</p>
                  <p className="mt-0.5 text-[14px] font-semibold text-[#19191F] tabular-nums">
                    ₹18,500 · Paid
                  </p>
                </div>
                <div>
                  <p className="gl-label text-[#62626D]">30-day attendance</p>
                  <p className="mt-0.5 text-[14px] font-semibold text-[#C51D35] tabular-nums">
                    22 check-ins
                  </p>
                </div>
              </div>
            </div>
          </article>

          {/* 2. Biometric Attendance & Access */}
          <article className="gl-card col-span-5 flex flex-col justify-between gap-6 border-[#C51D35]/20 bg-[#FBECEF] p-7">
            <header className="flex flex-col gap-2">
              <span className="gl-kicker">Biometric attendance &amp; access</span>
              <h3 className="gl-h3 text-[#19191F]">Automated gate eligibility</h3>
              <p className="gl-body text-[#62626D]">
                Connect wall terminals to live membership status so check-ins, check-outs, and
                access rules stay accurate.
              </p>
            </header>

            <div className="flex flex-col gap-3 rounded-[6px] border border-[#E4DDE0] bg-white p-4">
              <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-2.5">
                <span className="text-[13px] font-semibold text-[#19191F]">
                  Main Entrance Terminal
                </span>
                <span className="text-[11px] font-medium text-[#15803D]">Connected</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-[#19191F]">Ananya Sharma</p>
                  <p className="text-[12px] text-[#62626D] tabular-nums">Check-in · 07:42 AM</p>
                </div>
                <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                  Eligible
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-[#19191F]">Karthik Reddy</p>
                  <p className="text-[12px] text-[#62626D] tabular-nums">Check-out · 08:15 AM</p>
                </div>
                <span className="rounded-[4px] border border-[#E4DDE0] bg-[#F9F7F4] px-2 py-0.5 text-[11px] font-medium text-[#62626D]">
                  Logged
                </span>
              </div>
            </div>
          </article>

          {/* 3. Finance and Revenue */}
          <article className="gl-card col-span-5 flex flex-col justify-between gap-6 bg-white p-7">
            <header className="flex flex-col gap-2">
              <span className="gl-kicker">Finance &amp; revenue</span>
              <h3 className="gl-h3 text-[#19191F]">Clear INR billing &amp; cashflow</h3>
              <p className="gl-body text-[#62626D]">
                Track collections, GST-ready invoices, branch expenses, and pending dues without
                spreadsheets.
              </p>
            </header>

            <div className="flex flex-col gap-4 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="gl-label text-[#62626D]">Quarterly collected</p>
                  <p className="mt-1 text-[28px] font-semibold tracking-tight text-[#19191F] tabular-nums">
                    ₹18,45,200
                  </p>
                </div>
                <span className="text-[12px] font-medium text-[#15803D] tabular-nums">+14.2%</span>
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-[#E4DDE0] pt-3">
                <div>
                  <p className="gl-label text-[#62626D]">Invoices settled</p>
                  <p className="mt-0.5 text-[14px] font-semibold text-[#19191F] tabular-nums">
                    384 / 392
                  </p>
                </div>
                <div>
                  <p className="gl-label text-[#62626D]">Monthly expenses</p>
                  <p className="mt-0.5 text-[14px] font-semibold text-[#19191F] tabular-nums">
                    ₹2,14,000
                  </p>
                </div>
              </div>
            </div>
          </article>

          {/* 4. Multi-Branch Management */}
          <article className="gl-card col-span-7 flex flex-col justify-between gap-6 bg-white p-7">
            <header className="flex flex-col gap-2">
              <span className="gl-kicker">Multi-branch management</span>
              <h3 className="gl-h3 text-[#19191F]">Compare every location side by side</h3>
              <p className="gl-body max-w-xl text-[#62626D]">
                Monitor branch-specific active members, monthly revenue, and daily attendance from
                one owner view.
              </p>
            </header>

            <div className="overflow-hidden rounded-[6px] border border-[#E4DDE0]">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-[#E4DDE0] bg-[#F9F7F4]">
                  <tr>
                    <th className="px-4 py-2.5 text-[12px] font-medium text-[#62626D]">Branch</th>
                    <th className="px-4 py-2.5 text-[12px] font-medium text-[#62626D]">
                      Active members
                    </th>
                    <th className="px-4 py-2.5 text-[12px] font-medium text-[#62626D]">
                      Monthly revenue
                    </th>
                    <th className="px-4 py-2.5 text-[12px] font-medium text-[#62626D]">
                      Today&apos;s attendance
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DDE0] bg-white text-[13px]">
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#19191F]">Indiranagar Flagship</td>
                    <td className="px-4 py-3 text-[#19191F] tabular-nums">612</td>
                    <td className="px-4 py-3 font-medium text-[#19191F] tabular-nums">₹3,24,500</td>
                    <td className="px-4 py-3 font-medium text-[#C51D35] tabular-nums">164</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#19191F]">Koramangala Studio</td>
                    <td className="px-4 py-3 text-[#19191F] tabular-nums">418</td>
                    <td className="px-4 py-3 font-medium text-[#19191F] tabular-nums">₹2,18,000</td>
                    <td className="px-4 py-3 font-medium text-[#C51D35] tabular-nums">102</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#19191F]">HSR Layout</td>
                    <td className="px-4 py-3 text-[#19191F] tabular-nums">254</td>
                    <td className="px-4 py-3 font-medium text-[#19191F] tabular-nums">₹1,00,300</td>
                    <td className="px-4 py-3 font-medium text-[#C51D35] tabular-nums">52</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>

          {/* 5. Staff and Trainer Management */}
          <article className="gl-card col-span-6 flex flex-col justify-between gap-6 bg-white p-7">
            <header className="flex flex-col gap-2">
              <span className="gl-kicker">Staff &amp; trainer management</span>
              <h3 className="gl-h3 text-[#19191F]">Structured roles &amp; coach assignments</h3>
              <p className="gl-body text-[#62626D]">
                Assign branch managers, front-desk staff, and personal trainers with clear
                permissions and client rosters.
              </p>
            </header>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[#19191F]">Siddharth Joshi</span>
                  <span className="rounded-[4px] bg-[#FBECEF] px-2 py-0.5 text-[11px] font-medium text-[#C51D35]">
                    Head Coach
                  </span>
                </div>
                <p className="gl-body-sm text-[#62626D] tabular-nums">
                  18 assigned members · Indiranagar
                </p>
              </div>
              <div className="flex flex-col gap-1.5 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[#19191F]">Meera Deshmukh</span>
                  <span className="rounded-[4px] border border-[#E4DDE0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#19191F]">
                    Branch Lead
                  </span>
                </div>
                <p className="gl-body-sm text-[#62626D]">Koramangala · Billing &amp; Desk</p>
              </div>
            </div>
          </article>

          {/* 6. Member Portal */}
          <article
            id="member-portal"
            className="gl-card col-span-6 grid grid-cols-12 items-center gap-6 border-[#C51D35]/20 bg-[#FBECEF] p-7"
          >
            <div className="col-span-7 flex flex-col gap-2.5">
              <span className="gl-kicker">Member portal</span>
              <h3 className="gl-h3 text-[#19191F]">Self-service access for every member</h3>
              <p className="gl-body text-[#62626D]">
                Members view their active plan, attendance history, workout schedule, and renew
                online without front-desk friction.
              </p>
            </div>

            <div className="col-span-5 rounded-[10px] bg-[#19191F] p-2">
              <div className="flex flex-col gap-2.5 rounded-[6px] bg-white p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#19191F]">
                    Gym<span className="text-[#C51D35]">OS</span>
                  </span>
                  <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-medium text-[#14532D]">
                    Active
                  </span>
                </div>
                <div className="rounded-[4px] border border-[#E4DDE0] bg-[#F9F7F4] p-2.5">
                  <p className="text-[11px] text-[#62626D]">Annual Pro Plan</p>
                  <p className="mt-0.5 text-[12px] font-semibold text-[#19191F] tabular-nums">
                    Valid till 14 Nov 2026
                  </p>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#62626D]">This month</span>
                  <span className="font-semibold text-[#C51D35] tabular-nums">16 check-ins</span>
                </div>
                <div className="rounded-[4px] bg-[#C51D35] py-1.5 text-center text-[11px] font-medium text-white">
                  Renew membership
                </div>
              </div>
            </div>
          </article>
        </div>

        {/* Mobile Stacked Bento Cards */}
        <div className="flex flex-col gap-4 lg:hidden">
          <article className="gl-card flex flex-col gap-3 bg-white p-5">
            <span className="gl-kicker">Member management</span>
            <h3 className="gl-h3 text-[#19191F]">Complete member records</h3>
            <div className="flex flex-col gap-1.5 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-semibold text-[#19191F]">Vikramaditya Rao</span>
                <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                  Active
                </span>
              </div>
              <p className="gl-body-sm text-[#62626D] tabular-nums">
                Renewal: 14 Nov 2026 · Last paid: ₹18,500
              </p>
            </div>
          </article>

          <article className="gl-card flex flex-col gap-3 border-[#C51D35]/20 bg-[#FBECEF] p-5">
            <span className="gl-kicker">Biometric attendance</span>
            <h3 className="gl-h3 text-[#19191F]">Automated gate eligibility</h3>
            <div className="flex items-center justify-between rounded-[6px] border border-[#E4DDE0] bg-white p-3.5">
              <div>
                <p className="text-[13px] font-medium text-[#19191F]">Ananya Sharma</p>
                <p className="text-[12px] text-[#62626D] tabular-nums">Check-in · 07:42 AM</p>
              </div>
              <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                Eligible
              </span>
            </div>
          </article>

          <article className="gl-card flex flex-col gap-3 bg-white p-5">
            <span className="gl-kicker">Finance &amp; revenue</span>
            <h3 className="gl-h3 text-[#19191F]">Clear INR billing &amp; cashflow</h3>
            <div className="flex items-baseline justify-between rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
              <span className="text-[22px] font-semibold text-[#19191F] tabular-nums">
                ₹18,45,200
              </span>
              <span className="text-[12px] font-medium text-[#15803D] tabular-nums">
                384 invoices paid
              </span>
            </div>
          </article>

          <article className="gl-card flex flex-col gap-3 bg-white p-5">
            <span className="gl-kicker">Multi-branch &amp; staff</span>
            <h3 className="gl-h3 text-[#19191F]">Every branch and coach aligned</h3>
            <div className="flex flex-col gap-2">
              <div className="flex justify-between rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3 text-[13px]">
                <span className="font-medium text-[#19191F]">Indiranagar Flagship</span>
                <span className="font-semibold text-[#19191F] tabular-nums">₹3,24,500</span>
              </div>
              <div className="flex justify-between rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3 text-[13px]">
                <span className="font-medium text-[#19191F]">Koramangala Studio</span>
                <span className="font-semibold text-[#19191F] tabular-nums">₹2,18,000</span>
              </div>
            </div>
          </article>

          <article
            id="member-portal-mobile"
            className="gl-card flex flex-col gap-2 border-[#C51D35]/20 bg-[#FBECEF] p-5"
          >
            <span className="gl-kicker">Member portal</span>
            <h3 className="gl-h3 text-[#19191F]">Self-service member account</h3>
            <p className="gl-body-sm text-[#62626D]">
              Members view active plans, attendance streaks, workouts, and renew online.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}
