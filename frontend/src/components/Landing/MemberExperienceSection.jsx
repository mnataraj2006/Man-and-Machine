import React from 'react';

const CAPABILITIES = [
  'Membership status',
  'Attendance history',
  'Workout plans',
  'Online renewals',
];

export default function MemberExperienceSection() {
  return (
    <section className="gl-section border-b border-[#E4E4E7] bg-[#F4F3EF]">
      <div className="gl-container grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="space-y-5 lg:col-span-5">
          <p className="gl-kicker">Member portal</p>
          <h2 className="gl-h2 text-[#19191D]">Your members. More connected.</h2>
          <p className="gl-lead text-[#71717A]">
            Everything members need, right from their own account.
          </p>

          <ul className="grid grid-cols-2 gap-2.5 pt-1">
            {CAPABILITIES.map((item) => (
              <li
                key={item}
                className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2.5 text-[13px] font-medium text-[#19191D]"
              >
                {item}
              </li>
            ))}
          </ul>

          <p className="gl-body-sm text-[#71717A]">
            Available with eligible subscription plans.
          </p>
        </div>

        {/* Realistic Dual Smartphone Composition */}
        <div className="lg:col-span-7">
          <div className="grid grid-cols-1 items-center justify-items-center gap-6 sm:grid-cols-2">
            {/* Phone 1: Membership & Workouts */}
            <div className="gl-device-shadow w-full max-w-[280px] rounded-[28px] border-[6px] border-[#19191D] bg-[#FFFFFF] p-4">
              <div className="mx-auto mb-3 h-3 w-16 rounded-full bg-[#19191D]" aria-hidden="true" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#C51D35]">
                Member Portal
              </p>
              <p className="mt-0.5 text-[15px] font-semibold text-[#19191D]">Welcome, Arjun</p>

              <div className="mt-3 rounded-[8px] bg-[#19191D] p-3.5 text-white">
                <p className="text-[10px] text-white/60">ACTIVE MEMBERSHIP</p>
                <p className="mt-0.5 text-[15px] font-semibold">Annual Strength</p>
                <p className="mt-0.5 text-[11px] text-white/70">Valid until 14 Feb 2027</p>
                <span className="mt-2.5 inline-flex rounded-[4px] bg-[#15803D] px-2 py-0.5 text-[10px] font-medium text-white">
                  Eligible
                </span>
              </div>

              <div className="mt-3 rounded-[8px] border border-[#E4E4E7] bg-[#F4F3EF]/60 p-3">
                <p className="text-[11px] font-semibold text-[#19191D]">Today&apos;s Workout</p>
                <ul className="mt-1.5 space-y-1 text-[11px] text-[#71717A]">
                  <li>Barbell Bench Press · 4 × 8</li>
                  <li>Bent-Over Row · 4 × 10</li>
                  <li>Overhead Press · 3 × 10</li>
                </ul>
              </div>

              <div className="mt-3 rounded-[6px] bg-[#C51D35] py-2 text-center text-[11px] font-medium text-white">
                Renew Membership Online
              </div>
            </div>

            {/* Phone 2: Attendance History */}
            <div className="gl-device-shadow hidden w-full max-w-[280px] translate-y-4 rounded-[28px] border-[6px] border-[#19191D] bg-[#FFFFFF] p-4 sm:block">
              <div className="mx-auto mb-3 h-3 w-16 rounded-full bg-[#19191D]" aria-hidden="true" />
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#C51D35]">
                Attendance
              </p>
              <p className="mt-0.5 text-[15px] font-semibold text-[#19191D] tabular-nums">
                22 Visits This Month
              </p>

              <div className="mt-3 rounded-[8px] border border-[#E4E4E7] bg-[#F4F3EF]/60 p-3">
                <p className="text-[10px] text-[#71717A]">Assigned Coach</p>
                <p className="mt-0.5 text-[13px] font-semibold text-[#19191D]">Meera Sundaram</p>
                <p className="mt-0.5 text-[11px] text-[#15803D]">Next Session: Thu, 7:00 AM</p>
              </div>

              <div className="mt-3 space-y-2">
                {[
                  ['Today · 07:42 AM', 'Main Branch'],
                  ['04 Dec · 07:15 AM', 'Main Branch'],
                  ['02 Dec · 06:50 PM', 'Velachery'],
                ].map(([dt, br]) => (
                  <div
                    key={dt}
                    className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2"
                  >
                    <p className="text-[11px] font-semibold text-[#19191D] tabular-nums">{dt}</p>
                    <p className="text-[10px] text-[#71717A]">{br} · Biometric check-in</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
