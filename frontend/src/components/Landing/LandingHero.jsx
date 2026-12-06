import React from 'react';
import { ArrowRight } from 'lucide-react';

const BAR_HEIGHTS = [54, 66, 61, 78, 86, 96];
const BAR_MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function LandingHero({ go, scrollToSection }) {
  return (
    <section className="relative overflow-hidden bg-[#FFFFFF]">
      <div className="gl-container grid grid-cols-1 items-center gap-10 pb-12 pt-8 lg:grid-cols-12 lg:gap-10 lg:pb-16 lg:pt-12">
        {/* Left Column */}
        <div className="gl-hero-enter flex flex-col gap-5 lg:col-span-5">
          <p className="gl-kicker">Gym management software</p>

          <h1 className="gl-h1 text-balance text-[#19191D]">
            <span className="block">Your gym.</span>
            <span className="block text-[#C51D35]">One powerful platform.</span>
          </h1>

          <p className="gl-lead max-w-md text-pretty text-[#71717A]">
            Manage memberships, payments, attendance and your team — all in one place.
          </p>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <button
              type="button"
              onClick={() => go('/register-gym')}
              className="gl-btn-primary h-11 px-5"
            >
              <span>Register Your Gym</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('pricing')}
              className="text-[14px] font-medium text-[#19191D] underline decoration-[#D4D4D8] underline-offset-4 transition-colors duration-150 hover:text-[#C51D35] hover:decoration-[#C51D35] cursor-pointer"
            >
              View Pricing
            </button>
          </div>

          <p className="gl-body-sm pt-1 text-[#71717A]">
            Joining an existing gym?{' '}
            <button
              type="button"
              onClick={() => go('/register-member')}
              className="font-medium text-[#19191D] underline decoration-[#D4D4D8] underline-offset-4 transition-colors duration-150 hover:text-[#C51D35] hover:decoration-[#C51D35] cursor-pointer"
            >
              Join your gym →
            </button>
          </p>
        </div>

        {/* Right Column — Layered Product Composition over Architectural Gym Backdrop */}
        <div className="gl-hero-enter-delay lg:col-span-7">
          <div className="relative rounded-[8px] border border-[#E4E4E7] bg-[#F4F3EF] p-4 sm:p-6 lg:p-7">
            {/* Architectural Gym Reception Backdrop */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[8px]">
              <img
                src="/landing/gym-reception.webp"
                alt=""
                width="1280"
                height="720"
                loading="eager"
                fetchPriority="high"
                className="h-full w-full object-cover opacity-25"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-[#F4F3EF]/90 via-[#F4F3EF]/65 to-transparent" />
            </div>

            <div className="relative z-10 flex flex-col gap-4 lg:pb-8">
              {/* Laptop Admin Display */}
              <div className="gl-device-shadow overflow-hidden rounded-[8px] border border-[#19191D]/15 bg-[#FFFFFF]">
                <div className="flex items-center justify-between border-b border-[#E4E4E7] bg-[#F4F3EF] px-3.5 py-2">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="h-2 w-2 rounded-full bg-[#D4D4D8]" />
                    <span className="h-2 w-2 rounded-full bg-[#D4D4D8]" />
                    <span className="h-2 w-2 rounded-full bg-[#D4D4D8]" />
                  </div>
                  <span className="text-[11px] font-medium text-[#71717A]">
                    GymOS Admin · Overview
                  </span>
                  <span className="text-[10px] font-medium text-[#71717A]">
                    Product preview
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-12 sm:p-5">
                  {/* KPI Row */}
                  <div className="grid grid-cols-3 gap-2.5 sm:col-span-12">
                    <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 sm:p-3">
                      <p className="text-[10px] font-medium text-[#71717A] sm:text-[11px]">
                        Active Members
                      </p>
                      <p className="mt-1 text-[16px] font-semibold text-[#19191D] tabular-nums sm:text-[20px]">
                        1,104
                      </p>
                    </div>
                    <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 sm:p-3">
                      <p className="text-[10px] font-medium text-[#71717A] sm:text-[11px]">
                        Monthly Revenue
                      </p>
                      <p className="mt-1 text-[16px] font-semibold text-[#19191D] tabular-nums sm:text-[20px]">
                        ₹6,84,500
                      </p>
                    </div>
                    <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 sm:p-3">
                      <p className="text-[10px] font-medium text-[#71717A] sm:text-[11px]">
                        Check-ins Today
                      </p>
                      <p className="mt-1 text-[16px] font-semibold text-[#15803D] tabular-nums sm:text-[20px]">
                        312
                      </p>
                    </div>
                  </div>

                  {/* Mini Revenue Trend */}
                  <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-3.5 sm:col-span-7">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[#19191D]">
                        Monthly Collections
                      </span>
                      <span className="text-[11px] font-medium text-[#15803D] tabular-nums">
                        +14.2%
                      </span>
                    </div>
                    <div className="mt-4 flex h-24 items-end gap-2">
                      {BAR_HEIGHTS.map((h, idx) => (
                        <div key={BAR_MONTHS[idx]} className="flex flex-1 flex-col items-center gap-1">
                          <div
                            className={`w-full rounded-[3px] ${
                              idx === BAR_HEIGHTS.length - 1
                                ? 'bg-[#C51D35]'
                                : 'bg-[#19191D]/15'
                            }`}
                            style={{ height: `${h}%` }}
                          />
                          <span className="text-[10px] text-[#71717A]">{BAR_MONTHS[idx]}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Live Gate Feed */}
                  <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-3.5 sm:col-span-5">
                    <span className="text-[12px] font-semibold text-[#19191D]">
                      Entrance Feed
                    </span>
                    <div className="mt-2.5 space-y-2 text-[11px]">
                      {[
                        ['Arjun M.', '07:42 AM', 'Allowed'],
                        ['Priya N.', '07:39 AM', 'Allowed'],
                        ['Sneha I.', '07:31 AM', 'Allowed'],
                      ].map(([name, time, status]) => (
                        <div
                          key={name}
                          className="flex items-center justify-between border-b border-[#F4F3EF] pb-1.5 last:border-b-0 last:pb-0"
                        >
                          <div>
                            <p className="font-medium text-[#19191D]">{name}</p>
                            <p className="text-[10px] text-[#71717A] tabular-nums">{time}</p>
                          </div>
                          <span className="rounded-[4px] bg-[#DCFCE7] px-1.5 py-0.5 text-[10px] font-medium text-[#14532D]">
                            {status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Overlapping Devices Row (Mobile Member Portal + Biometric Hardware Terminal) */}
              <div className="grid grid-cols-2 gap-3 lg:absolute lg:bottom-0 lg:right-4 lg:flex lg:items-end lg:gap-4">
                {/* Biometric Facial Recognition Terminal */}
                <div className="gl-overlay-shadow flex items-center gap-3 rounded-[8px] border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 sm:w-56">
                  <img
                    src="/landing/biometric-terminal.webp"
                    alt="Supported wall-mounted biometric facial recognition terminal"
                    width="720"
                    height="720"
                    loading="eager"
                    className="h-14 w-14 shrink-0 rounded-[6px] object-cover sm:h-16 sm:w-16"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-semibold text-[#19191D]">
                      Facial Terminal
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#71717A]">Main Entrance</p>
                    <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-[#15803D]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                      Synced
                    </p>
                  </div>
                </div>

                {/* Mobile Member Portal */}
                <div className="gl-overlay-shadow rounded-[8px] border border-[#19191D] bg-[#19191D] p-2.5 text-white sm:w-48">
                  <div className="rounded-[5px] bg-[#FFFFFF] p-2.5 text-[#19191D]">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-[#C51D35]">
                      Member Portal
                    </p>
                    <p className="mt-0.5 text-[12px] font-semibold text-[#19191D]">
                      Annual Strength
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[10px]">
                      <span className="text-[#71717A]">22 visits</span>
                      <span className="rounded-[3px] bg-[#DCFCE7] px-1.5 py-0.5 font-medium text-[#14532D]">
                        Eligible
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
