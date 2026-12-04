import React from 'react';

export default function FeatureShowcase() {
  return (
    <section id="features" className="py-stitch-section bg-[#F9F7F4]">
      <div className="px-stitch-margin mx-auto flex max-w-7xl flex-col gap-8 lg:gap-12">
        <div className="flex max-w-2xl flex-col gap-3 lg:gap-4">
          <h2 className="font-display text-display-lg-stitch text-balance text-[#19191F]">
            One platform. Everything your gym needs.
          </h2>
          <p className="font-body text-body-md-stitch text-pretty text-[#62626D] lg:text-body-lg-stitch">
            Replace disconnected tools and manual processes with one unified operating system built
            specifically for gym businesses.
          </p>
        </div>

        {/* Desktop Asymmetric Bento Grid */}
        <div className="hidden grid-cols-12 items-stretch gap-6 lg:grid">
          {/* 1. Member Management (7 cols, Pure White) */}
          <article className="col-span-7 flex flex-col justify-between gap-6 rounded-[16px] border border-[#E4DDE0] bg-white p-8 shadow-sm">
            <header className="flex flex-col gap-2">
              <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
                Member management
              </span>
              <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                Complete member records at a glance
              </h3>
              <p className="max-w-xl font-body text-body-md-stitch text-[#62626D]">
                Keep every member profile, active plan, renewal schedule, payment history, and
                attendance streak organized in a single timeline.
              </p>
            </header>

            <div className="flex flex-col gap-4 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-5">
              <div className="flex items-center justify-between gap-4 border-b border-[#E4DDE0] pb-4">
                <div className="flex items-center gap-3.5">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#19191F] font-headline text-title-lg-stitch text-white">
                    VR
                  </span>
                  <div>
                    <p className="font-headline text-title-lg-stitch text-[#19191F]">
                      Vikramaditya Rao
                    </p>
                    <p className="font-body text-body-sm-stitch text-[#62626D]">
                      Member ID: GYM-4092 · Indiranagar Flagship
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#DCFCE7] px-3 py-1 font-label text-label-md-stitch text-[#14532D]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                  Active · Annual Pro
                </span>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <p className="font-label text-label-md-stitch text-[#62626D]">Next renewal</p>
                  <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                    14 Nov 2026
                  </p>
                </div>
                <div>
                  <p className="font-label text-label-md-stitch text-[#62626D]">Last payment</p>
                  <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                    ₹18,500 · Paid
                  </p>
                </div>
                <div>
                  <p className="font-label text-label-md-stitch text-[#62626D]">30-day attendance</p>
                  <p className="font-title text-title-md-stitch text-[#C51D35] tabular-nums">
                    22 check-ins
                  </p>
                </div>
              </div>
            </div>
          </article>

          {/* 2. Biometric Attendance & Access (5 cols, Soft Rose) */}
          <article className="col-span-5 flex flex-col justify-between gap-6 rounded-[16px] border border-[#C51D35]/20 bg-[#FBECEF] p-8 shadow-sm">
            <header className="flex flex-col gap-2">
              <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
                Biometric attendance &amp; access
              </span>
              <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                Automated gate eligibility
              </h3>
              <p className="font-body text-body-md-stitch text-[#62626D]">
                Connect wall terminals to live membership status so check-ins, check-outs, and
                access rules stay accurate.
              </p>
            </header>

            <div className="flex flex-col gap-3 rounded-[12px] border border-[#E4DDE0] bg-white p-4">
              <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-2.5">
                <span className="font-title text-title-md-stitch text-[#19191F]">
                  Main Entrance Terminal
                </span>
                <span className="font-label text-label-md-stitch text-[#15803D]">Connected</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                    Ananya Sharma
                  </p>
                  <p className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
                    Check-in · 07:42 AM
                  </p>
                </div>
                <span className="rounded-[8px] bg-[#DCFCE7] px-2.5 py-1 font-label text-label-md-stitch text-[#14532D]">
                  Eligible
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                    Karthik Reddy
                  </p>
                  <p className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
                    Check-out · 08:15 AM
                  </p>
                </div>
                <span className="rounded-[8px] border border-[#E4DDE0] bg-[#F9F7F4] px-2.5 py-1 font-label text-label-md-stitch text-[#62626D]">
                  Logged
                </span>
              </div>
            </div>
          </article>

          {/* 3. Finance and Revenue (5 cols, Pure White) */}
          <article className="col-span-5 flex flex-col justify-between gap-6 rounded-[16px] border border-[#E4DDE0] bg-white p-8 shadow-sm">
            <header className="flex flex-col gap-2">
              <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
                Finance &amp; revenue
              </span>
              <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                Clear INR billing &amp; cashflow
              </h3>
              <p className="font-body text-body-md-stitch text-[#62626D]">
                Track collections, GST-ready invoices, branch expenses, and pending dues without
                spreadsheets.
              </p>
            </header>

            <div className="flex flex-col gap-4 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="font-label text-label-md-stitch text-[#62626D]">Quarterly collected</p>
                  <p className="font-headline text-headline-lg-stitch text-[#19191F] tabular-nums">
                    ₹18,45,200
                  </p>
                </div>
                <span className="font-label text-label-md-stitch text-[#15803D] tabular-nums">
                  +14.2%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-[#E4DDE0] pt-2">
                <div>
                  <p className="font-label text-label-md-stitch text-[#62626D]">Invoices settled</p>
                  <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                    384 / 392
                  </p>
                </div>
                <div>
                  <p className="font-label text-label-md-stitch text-[#62626D]">Monthly expenses</p>
                  <p className="font-title text-title-md-stitch text-[#19191F] tabular-nums">
                    ₹2,14,000
                  </p>
                </div>
              </div>
            </div>
          </article>

          {/* 4. Multi-Branch Management (7 cols, Pure White) */}
          <article className="col-span-7 flex flex-col justify-between gap-6 rounded-[16px] border border-[#E4DDE0] bg-white p-8 shadow-sm">
            <header className="flex flex-col gap-2">
              <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
                Multi-branch management
              </span>
              <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                Compare every location side by side
              </h3>
              <p className="max-w-xl font-body text-body-md-stitch text-[#62626D]">
                Monitor branch-specific active members, monthly revenue, and daily attendance from
                one owner view.
              </p>
            </header>

            <div className="overflow-hidden rounded-[12px] border border-[#E4DDE0]">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-[#E4DDE0] bg-[#F9F7F4]">
                  <tr>
                    <th className="px-4 py-3 font-label text-label-md-stitch text-[#62626D]">
                      Branch
                    </th>
                    <th className="px-4 py-3 font-label text-label-md-stitch text-[#62626D]">
                      Active members
                    </th>
                    <th className="px-4 py-3 font-label text-label-md-stitch text-[#62626D]">
                      Monthly revenue
                    </th>
                    <th className="px-4 py-3 font-label text-label-md-stitch text-[#62626D]">
                      Today&apos;s attendance
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DDE0] bg-white">
                  <tr>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-semibold text-[#19191F]">
                      Indiranagar Flagship
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch text-[#19191F] tabular-nums">
                      612
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-medium text-[#19191F] tabular-nums">
                      ₹3,24,500
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-medium text-[#C51D35] tabular-nums">
                      164
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-semibold text-[#19191F]">
                      Koramangala Studio
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch text-[#19191F] tabular-nums">
                      418
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-medium text-[#19191F] tabular-nums">
                      ₹2,18,000
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-medium text-[#C51D35] tabular-nums">
                      102
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-semibold text-[#19191F]">
                      HSR Layout
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch text-[#19191F] tabular-nums">
                      254
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-medium text-[#19191F] tabular-nums">
                      ₹1,00,300
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm-stitch font-medium text-[#C51D35] tabular-nums">
                      52
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>

          {/* 5. Staff and Trainer Management (6 cols, Pure White) */}
          <article className="col-span-6 flex flex-col justify-between gap-6 rounded-[16px] border border-[#E4DDE0] bg-white p-8 shadow-sm">
            <header className="flex flex-col gap-2">
              <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
                Staff &amp; trainer management
              </span>
              <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                Structured roles &amp; coach assignments
              </h3>
              <p className="font-body text-body-md-stitch text-[#62626D]">
                Assign branch managers, front-desk staff, and personal trainers with clear
                permissions and client rosters.
              </p>
            </header>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-title-md-stitch text-[#19191F]">
                    Siddharth Joshi
                  </span>
                  <span className="rounded bg-[#FBECEF] px-2 py-0.5 font-label text-label-md-stitch text-[#C51D35]">
                    Head Coach
                  </span>
                </div>
                <p className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
                  18 assigned members · Indiranagar
                </p>
              </div>
              <div className="flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-title-md-stitch text-[#19191F]">
                    Meera Deshmukh
                  </span>
                  <span className="rounded border border-[#E4DDE0] bg-white px-2 py-0.5 font-label text-label-md-stitch text-[#19191F]">
                    Branch Lead
                  </span>
                </div>
                <p className="font-body text-body-sm-stitch text-[#62626D]">
                  Koramangala · Billing &amp; Desk
                </p>
              </div>
            </div>
          </article>

          {/* 6. Member Portal (6 cols, Soft Rose) */}
          <article
            id="member-portal"
            className="col-span-6 grid grid-cols-12 items-center gap-6 rounded-[16px] border border-[#C51D35]/20 bg-[#FBECEF] p-8 shadow-sm"
          >
            <div className="col-span-7 flex flex-col gap-3">
              <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
                Member portal
              </span>
              <h3 className="font-headline text-headline-md-stitch text-[#19191F]">
                Self-service access for every member
              </h3>
              <p className="font-body text-body-md-stitch text-[#62626D]">
                Members view their active plan, attendance history, workout schedule, and renew
                online without front-desk friction.
              </p>
            </div>

            <div className="col-span-5 rounded-[24px] bg-[#19191F] p-2.5 shadow-lg">
              <div className="flex flex-col gap-3 rounded-[16px] bg-white p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-headline text-label-lg-stitch text-[#19191F]">
                    Gym<span className="text-[#C51D35]">OS</span>
                  </span>
                  <span className="rounded bg-[#DCFCE7] px-2 py-0.5 font-label text-label-md-stitch text-[#14532D]">
                    Active
                  </span>
                </div>
                <div className="rounded border border-[#E4DDE0] bg-[#F9F7F4] p-2.5">
                  <p className="font-label text-label-md-stitch text-[#62626D]">Annual Pro Plan</p>
                  <p className="font-body text-body-sm-stitch font-semibold text-[#19191F] tabular-nums">
                    Valid till 14 Nov 2026
                  </p>
                </div>
                <div className="flex items-center justify-between text-body-sm-stitch">
                  <span className="text-[#62626D]">This month</span>
                  <span className="font-semibold text-[#C51D35] tabular-nums">16 check-ins</span>
                </div>
                <div className="rounded-[8px] bg-[#C51D35] py-2 text-center font-label text-label-md-stitch text-white">
                  Renew membership
                </div>
              </div>
            </div>
          </article>
        </div>

        {/* Mobile Stacked Bento Cards */}
        <div className="flex flex-col gap-5 lg:hidden">
          <article className="flex flex-col gap-4 rounded-[16px] border border-[#E4DDE0] bg-white p-5">
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Member management
            </span>
            <h3 className="font-headline text-headline-sm-stitch text-[#19191F]">
              Complete member records
            </h3>
            <div className="flex flex-col gap-2 rounded border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-title text-title-md-stitch text-[#19191F]">
                  Vikramaditya Rao
                </span>
                <span className="rounded bg-[#DCFCE7] px-2 py-0.5 font-label text-label-md-stitch text-[#14532D]">
                  Active
                </span>
              </div>
              <p className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
                Renewal: 14 Nov 2026 · Last paid: ₹18,500
              </p>
            </div>
          </article>

          <article className="flex flex-col gap-4 rounded-[16px] border border-[#C51D35]/20 bg-[#FBECEF] p-5">
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Biometric attendance
            </span>
            <h3 className="font-headline text-headline-sm-stitch text-[#19191F]">
              Automated gate eligibility
            </h3>
            <div className="flex items-center justify-between rounded border border-[#E4DDE0] bg-white p-3.5">
              <div>
                <p className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                  Ananya Sharma
                </p>
                <p className="font-body text-body-sm-stitch text-[#62626D] tabular-nums">
                  Check-in · 07:42 AM
                </p>
              </div>
              <span className="rounded bg-[#DCFCE7] px-2.5 py-1 font-label text-label-md-stitch text-[#14532D]">
                Eligible
              </span>
            </div>
          </article>

          <article className="flex flex-col gap-4 rounded-[16px] border border-[#E4DDE0] bg-white p-5">
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Finance &amp; revenue
            </span>
            <h3 className="font-headline text-headline-sm-stitch text-[#19191F]">
              Clear INR billing &amp; cashflow
            </h3>
            <div className="flex items-baseline justify-between rounded border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
              <span className="font-headline text-headline-md-stitch text-[#19191F] tabular-nums">
                ₹18,45,200
              </span>
              <span className="font-label text-label-md-stitch text-[#15803D] tabular-nums">
                384 invoices paid
              </span>
            </div>
          </article>

          <article className="flex flex-col gap-4 rounded-[16px] border border-[#E4DDE0] bg-white p-5">
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Multi-branch &amp; staff
            </span>
            <h3 className="font-headline text-headline-sm-stitch text-[#19191F]">
              Every branch and coach aligned
            </h3>
            <div className="flex flex-col gap-2">
              <div className="flex justify-between rounded border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                <span className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                  Indiranagar Flagship
                </span>
                <span className="font-body text-body-sm-stitch font-semibold text-[#19191F] tabular-nums">
                  ₹3,24,500
                </span>
              </div>
              <div className="flex justify-between rounded border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                <span className="font-body text-body-sm-stitch font-medium text-[#19191F]">
                  Koramangala Studio
                </span>
                <span className="font-body text-body-sm-stitch font-semibold text-[#19191F] tabular-nums">
                  ₹2,18,000
                </span>
              </div>
            </div>
          </article>

          <article
            id="member-portal-mobile"
            className="flex flex-col gap-4 rounded-[16px] border border-[#C51D35]/20 bg-[#FBECEF] p-5"
          >
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Member portal
            </span>
            <h3 className="font-headline text-headline-sm-stitch text-[#19191F]">
              Self-service member account
            </h3>
            <p className="font-body text-body-sm-stitch text-[#62626D]">
              Members view active plans, attendance streaks, workouts, and renew online.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}
