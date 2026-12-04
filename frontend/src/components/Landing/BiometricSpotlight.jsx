import React from 'react';

function FacialTerminalVisual({ compact = false }) {
  return (
    <div
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-[12px] border border-[#E4DDE0] bg-gradient-to-br from-[#F3EFEB] via-[#F9F7F4] to-[#E9E3DF] ${
        compact ? 'h-64' : 'h-96'
      }`}
      role="img"
      aria-label="Wall-mounted facial recognition biometric access terminal connected to GymOS"
    >
      {/* Subtle wall architectural lines */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(25,25,31,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(25,25,31,0.06) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      {/* Wall-Mounted Terminal Device */}
      <div className="relative flex flex-col items-center">
        <div
          className={`relative flex flex-col items-center justify-between rounded-[20px] border border-[#32323D] bg-[#19191F] p-4 shadow-2xl ${
            compact ? 'h-52 w-36' : 'h-72 w-48'
          }`}
        >
          {/* Top dual-lens camera bar */}
          <div className="flex w-full items-center justify-center gap-2.5 pt-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#C51D35]" />
            <span className="h-2.5 w-2.5 rounded-full border border-white/25 bg-[#0D0D11]" />
            <span className="h-2.5 w-2.5 rounded-full border border-white/25 bg-[#0D0D11]" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
          </div>

          {/* Glass display screen with facial scan reticle */}
          <div className="relative flex w-full flex-1 flex-col items-center justify-center my-2.5 overflow-hidden rounded-[12px] border border-white/10 bg-gradient-to-b from-[#23232C] to-[#131318] p-3">
            <svg
              viewBox="0 0 100 100"
              className={compact ? 'h-20 w-20' : 'h-28 w-28'}
              fill="none"
              aria-hidden="true"
            >
              {/* Corner scan brackets */}
              <path d="M16 30 V16 H30" stroke="#C51D35" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M70 16 H84 V30" stroke="#C51D35" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M16 70 V84 H30" stroke="#C51D35" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M70 84 H84 V70" stroke="#C51D35" strokeWidth="2.5" strokeLinecap="round" />
              {/* Minimalist face geometry */}
              <circle cx="50" cy="44" r="14" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="2" />
              <path
                d="M32 76 C35 64, 65 64, 68 76"
                stroke="#FFFFFF"
                strokeOpacity="0.65"
                strokeWidth="2"
                strokeLinecap="round"
              />
              {/* Scan line */}
              <line x1="24" y1="50" x2="76" y2="50" stroke="#C51D35" strokeOpacity="0.85" strokeWidth="1.5" />
            </svg>

            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#86EFAC]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
              ELIGIBLE · ADMS
            </div>
          </div>

          {/* Bottom GymOS brand badge on terminal */}
          <div className="flex w-full items-center justify-between px-1 text-[10px] font-semibold text-white/70">
            <span>
              Gym<span className="text-[#C51D35]">OS</span> Gate
            </span>
            <span className="tabular-nums text-white/50">07:42 AM</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BiometricSpotlight() {
  return (
    <section className="py-stitch-section relative overflow-hidden bg-[#F9F7F4]">
      <div className="px-stitch-margin mx-auto grid max-w-7xl grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-10">
        {/* Mobile Header */}
        <div className="flex flex-col gap-2 lg:hidden">
          <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
            Biometric spotlight
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Smarter access. Seamless attendance.
          </h2>
        </div>

        {/* Left Hardware Terminal Card */}
        <div className="lg:col-span-5">
          <div className="w-full rounded-[24px] border border-[#E4DDE0] bg-white p-3 shadow-lg">
            <div className="hidden lg:block">
              <FacialTerminalVisual />
            </div>
            <div className="lg:hidden">
              <FacialTerminalVisual compact />
            </div>
            <div className="hidden items-center justify-between px-1 pt-3 lg:flex">
              <span className="font-label text-label-md-stitch text-[#19191F]">
                Wall-Mounted Facial Terminal
              </span>
              <span className="inline-flex items-center gap-1.5 font-label text-label-md-stitch text-[#15803D]">
                <span className="h-2 w-2 rounded-full bg-[#15803D]" />
                Synced
              </span>
            </div>
          </div>
        </div>

        {/* Right Software Attendance Interface & Copy */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="hidden flex-col gap-3 lg:flex">
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Biometric integration spotlight
            </span>
            <h2 className="font-display text-display-lg-stitch text-balance text-[#19191F]">
              Smarter access. Seamless attendance.
            </h2>
            <p className="font-body text-body-lg-stitch text-[#62626D]">
              Pair supported wall-mounted facial recognition terminals with GymOS to automate
              check-ins, check-outs, and membership-based door eligibility across your branches.
            </p>
          </div>

          {/* Desktop Live Biometric Attendance Console */}
          <div className="hidden flex-col gap-5 rounded-[16px] border border-[#E4DDE0] bg-white p-6 shadow-md lg:flex">
            <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-4">
              <div className="flex items-center gap-3">
                <span className="h-3 w-3 rounded-full bg-[#C51D35]" />
                <span className="font-headline text-title-lg-stitch text-[#19191F]">
                  Live Biometric Attendance Console
                </span>
              </div>
              <span className="font-label text-label-md-stitch text-[#62626D]">
                3 Terminals Connected
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-start gap-3 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="material-symbols-outlined text-[20px] text-[#C51D35]" aria-hidden="true">
                  login
                </span>
                <div>
                  <p className="font-title text-title-md-stitch text-[#19191F]">
                    Check-in &amp; check-out logs
                  </p>
                  <p className="font-body text-body-sm-stitch text-[#62626D]">
                    Instant timestamped entry and exit records.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="material-symbols-outlined text-[20px] text-[#C51D35]" aria-hidden="true">
                  verified
                </span>
                <div>
                  <p className="font-title text-title-md-stitch text-[#19191F]">
                    Membership eligibility
                  </p>
                  <p className="font-body text-body-sm-stitch text-[#62626D]">
                    Flags expired or paused plans automatically.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="material-symbols-outlined text-[20px] text-[#C51D35]" aria-hidden="true">
                  router
                </span>
                <div>
                  <p className="font-title text-title-md-stitch text-[#19191F]">
                    Connected terminals
                  </p>
                  <p className="font-body text-body-sm-stitch text-[#62626D]">
                    Live online/offline heartbeat per device.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="material-symbols-outlined text-[20px] text-[#C51D35]" aria-hidden="true">
                  domain
                </span>
                <div>
                  <p className="font-title text-title-md-stitch text-[#19191F]">
                    Multi-branch device control
                  </p>
                  <p className="font-body text-body-sm-stitch text-[#62626D]">
                    Manage access terminals across all locations.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Compact Console */}
          <div className="flex flex-col gap-3 rounded-[16px] border border-[#E4DDE0] bg-white p-5 lg:hidden">
            <p className="font-title text-title-md-stitch text-[#19191F]">
              Live Biometric Attendance Console
            </p>
            <p className="font-body text-body-sm-stitch text-[#62626D]">
              Check-ins, check-outs, terminal connectivity, and membership eligibility synced across
              branches.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
