import React from 'react';
import { Building2, CheckCircle2, Cloud, Cpu, LayoutDashboard, ScanFace } from 'lucide-react';

const CAPABILITIES = [
  { id: 'attendance', label: 'Automatic attendance', Icon: ScanFace },
  { id: 'access', label: 'Membership-based access', Icon: CheckCircle2 },
  { id: 'multi', label: 'Multi-location connectivity', Icon: Building2 },
];

const PIPELINE_NODES = [
  {
    id: 'terminal',
    step: '01',
    title: 'Biometric Terminal',
    detail: 'Supported facial & entrance hardware',
    Icon: ScanFace,
  },
  {
    id: 'connect',
    step: '02',
    title: 'GymOS Connect',
    detail: 'Local bridge syncing terminal events',
    Icon: Cpu,
    accent: true,
  },
  {
    id: 'cloud',
    step: '03',
    title: 'GymOS Cloud',
    detail: 'Verifies membership & branch rules',
    Icon: Cloud,
  },
  {
    id: 'dashboard',
    step: '04',
    title: 'Attendance Dashboard',
    detail: 'Real-time check-ins across branches',
    Icon: LayoutDashboard,
  },
];

const SIMULATED_EVENTS = [
  { time: '07:42:14', event: 'Member check-in', meta: 'Arjun Mehta · Main Entrance', ok: true },
  { time: '07:42:15', event: 'Attendance synchronized', meta: 'GymOS Connect → Cloud', ok: true },
  { time: '07:42:15', event: 'Membership eligibility verified', meta: 'Annual Strength · Active', ok: true },
  { time: '07:40:02', event: 'Device connection restored', meta: 'Velachery Turnstile · ADMS', ok: true },
];

export default function BiometricSpotlight() {
  return (
    <section className="gl-section gl-obsidian-grid bg-[#19191D] text-white">
      <div className="gl-container flex flex-col gap-10">
        <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <p className="gl-kicker">GymOS Connect</p>
            <h2 className="gl-h2 text-white">Your gym. Always connected.</h2>
            <p className="gl-lead max-w-2xl text-white/70">
              Connect supported biometric terminals with your GymOS workspace.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
            {CAPABILITIES.map(({ id, label, Icon }) => (
              <div
                key={id}
                className="flex items-center gap-3 rounded-[6px] border border-white/12 bg-white/[0.04] px-4 py-2.5 text-[14px] font-medium text-white"
              >
                <Icon className="h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Left: Hardware Imagery + Simulated Event Stream */}
          <div className="flex flex-col justify-between gap-4 rounded-[8px] border border-white/12 bg-white/[0.03] p-5 lg:col-span-5">
            <div className="flex items-center gap-4">
              <img
                src="/landing/biometric-terminal.webp"
                alt="Supported biometric facial recognition terminal"
                width="720"
                height="720"
                loading="lazy"
                className="h-24 w-24 shrink-0 rounded-[6px] border border-white/15 object-cover sm:h-28 sm:w-28"
              />
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  ADMS Bridge Active
                </span>
                <h3 className="mt-1 text-[16px] font-semibold text-white">
                  Supported Biometric Hardware
                </h3>
                <p className="mt-1 text-[12px] text-white/70">
                  Synchronizes check-ins and eligibility status with your branch workspace.
                </p>
              </div>
            </div>

            <div className="rounded-[6px] border border-white/10 bg-[#121216] p-3.5">
              <div className="mb-2.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-white/90">Synchronization Log</span>
                <span className="text-white/50">Simulated preview</span>
              </div>
              <div className="space-y-2">
                {SIMULATED_EVENTS.map((item) => (
                  <div
                    key={`${item.time}-${item.event}`}
                    className="flex items-center justify-between gap-3 border-t border-white/8 pt-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">{item.event}</p>
                      <p className="truncate text-white/50">{item.meta}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-white/50 tabular-nums">
                      {item.time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Animated Connectivity Pipeline */}
          <div className="flex flex-col justify-center rounded-[8px] border border-white/12 bg-white/[0.03] p-5 sm:p-7 lg:col-span-7">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {PIPELINE_NODES.map(({ id, step, title, detail, Icon, accent }) => (
                <div
                  key={id}
                  className={`relative rounded-[6px] border p-4 ${
                    accent
                      ? 'border-[#C51D35] bg-[#C51D35]/10'
                      : 'border-white/12 bg-[#121216]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold tabular-nums text-[#C51D35]">
                      {step}
                    </span>
                    <Icon className="h-4 w-4 text-white/70" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <h3 className="mt-2.5 text-[15px] font-semibold text-white">{title}</h3>
                  <p className="mt-1 text-[12px] text-white/70">{detail}</p>
                </div>
              ))}
            </div>

            {/* Animated Sync Line Footer */}
            <div className="mt-6 flex items-center gap-3 rounded-[6px] border border-white/10 bg-[#121216] px-4 py-3">
              <span className="shrink-0 text-[11px] font-medium text-white/70">
                Terminal → Connect → Cloud → Dashboard
              </span>
              <svg className="h-3 flex-1" viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden="true">
                <line
                  x1="0"
                  y1="6"
                  x2="240"
                  y2="6"
                  stroke="#C51D35"
                  strokeWidth="2"
                  className="gl-flow-line"
                />
              </svg>
              <span className="shrink-0 text-[11px] font-medium text-emerald-400">
                Synced
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
