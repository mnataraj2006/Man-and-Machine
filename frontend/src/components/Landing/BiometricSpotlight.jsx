import React from 'react';
import { Building2, LogIn, Router, ShieldCheck } from 'lucide-react';

function FacialTerminalVisual({ compact = false }) {
  return (
    <div
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-[6px] border border-[#E4DDE0] bg-[#F3EFEB] ${
        compact ? 'h-60' : 'h-88 py-8'
      }`}
      role="img"
      aria-label="Wall-mounted facial recognition biometric access terminal connected to GymOS"
    >
      <div
        className={`relative flex flex-col items-center justify-between rounded-[10px] border border-[#2D2D36] bg-[#19191F] p-4 ${
          compact ? 'h-48 w-36' : 'h-68 w-46'
        }`}
      >
        <div className="flex w-full items-center justify-center gap-2 pt-0.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#C51D35]" />
          <span className="h-2 w-2 rounded-full border border-white/25 bg-[#0D0D11]" />
          <span className="h-2 w-2 rounded-full border border-white/25 bg-[#0D0D11]" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
        </div>

        <div className="relative my-2 flex w-full flex-1 flex-col items-center justify-center overflow-hidden rounded-[6px] border border-white/10 bg-[#14141A] p-3">
          <svg
            viewBox="0 0 100 100"
            className={compact ? 'h-18 w-18' : 'h-24 w-24'}
            fill="none"
            aria-hidden="true"
          >
            <path d="M16 30 V16 H30" stroke="#C51D35" strokeWidth="2" strokeLinecap="round" />
            <path d="M70 16 H84 V30" stroke="#C51D35" strokeWidth="2" strokeLinecap="round" />
            <path d="M16 70 V84 H30" stroke="#C51D35" strokeWidth="2" strokeLinecap="round" />
            <path d="M70 84 H84 V70" stroke="#C51D35" strokeWidth="2" strokeLinecap="round" />
            <circle cx="50" cy="44" r="13" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.75" />
            <path
              d="M32 76 C35 64, 65 64, 68 76"
              stroke="#FFFFFF"
              strokeOpacity="0.65"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <line x1="24" y1="50" x2="76" y2="50" stroke="#C51D35" strokeOpacity="0.85" strokeWidth="1.5" />
          </svg>

          <div className="mt-1 inline-flex items-center gap-1.5 rounded-[4px] bg-[#DCFCE7]/15 px-2 py-0.5 text-[10px] font-medium text-[#86EFAC]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
            ELIGIBLE · ADMS
          </div>
        </div>

        <div className="flex w-full items-center justify-between px-0.5 text-[10px] font-medium text-white/70">
          <span>
            Gym<span className="text-[#C51D35]">OS</span> Gate
          </span>
          <span className="tabular-nums text-white/50">07:42 AM</span>
        </div>
      </div>
    </div>
  );
}

export default function BiometricSpotlight() {
  return (
    <section className="gl-section bg-[#F9F7F4]">
      <div className="gl-container grid grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col gap-2 lg:hidden">
          <span className="gl-kicker">Biometric spotlight</span>
          <h2 className="gl-h2 text-[#19191F]">Smarter access. Seamless attendance.</h2>
        </div>

        <div className="lg:col-span-5">
          <div className="gl-card w-full bg-white p-3">
            <div className="hidden lg:block">
              <FacialTerminalVisual />
            </div>
            <div className="lg:hidden">
              <FacialTerminalVisual compact />
            </div>
            <div className="hidden items-center justify-between px-1 pt-2.5 lg:flex">
              <span className="text-[12px] font-medium text-[#19191F]">
                Wall-Mounted Facial Terminal
              </span>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#15803D]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                Synced
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="hidden flex-col gap-3 lg:flex">
            <span className="gl-kicker">Biometric integration spotlight</span>
            <h2 className="gl-h2 text-balance text-[#19191F]">
              Smarter access. Seamless attendance.
            </h2>
            <p className="gl-lead text-[#62626D]">
              Pair supported wall-mounted facial recognition terminals with GymOS to automate
              check-ins, check-outs, and membership-based door eligibility across your branches.
            </p>
          </div>

          <div className="gl-card hidden flex-col gap-4 bg-white p-6 lg:flex">
            <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-3.5">
              <div className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-[#C51D35]" />
                <span className="text-[15px] font-semibold text-[#19191F]">
                  Live Biometric Attendance Console
                </span>
              </div>
              <span className="gl-label text-[#62626D]">3 Terminals Connected</span>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div className="flex items-start gap-3 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
                <LogIn className="mt-0.5 h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
                <div>
                  <p className="text-[13px] font-semibold text-[#19191F]">
                    Check-in &amp; check-out logs
                  </p>
                  <p className="gl-body-sm mt-0.5 text-[#62626D]">
                    Instant timestamped entry and exit records.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#C51D35]"
                  strokeWidth={1.75}
                />
                <div>
                  <p className="text-[13px] font-semibold text-[#19191F]">
                    Membership eligibility
                  </p>
                  <p className="gl-body-sm mt-0.5 text-[#62626D]">
                    Flags expired or paused plans automatically.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
                <Router className="mt-0.5 h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
                <div>
                  <p className="text-[13px] font-semibold text-[#19191F]">Connected terminals</p>
                  <p className="gl-body-sm mt-0.5 text-[#62626D]">
                    Live online/offline heartbeat per device.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-3.5">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
                <div>
                  <p className="text-[13px] font-semibold text-[#19191F]">
                    Multi-branch device control
                  </p>
                  <p className="gl-body-sm mt-0.5 text-[#62626D]">
                    Manage access terminals across all locations.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="gl-card flex flex-col gap-2 bg-white p-5 lg:hidden">
            <p className="text-[15px] font-semibold text-[#19191F]">
              Live Biometric Attendance Console
            </p>
            <p className="gl-body-sm text-[#62626D]">
              Check-ins, check-outs, terminal connectivity, and membership eligibility synced across
              branches.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
