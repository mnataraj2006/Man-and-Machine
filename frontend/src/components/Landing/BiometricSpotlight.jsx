import React from 'react';
import { Building2, CheckCircle2, ScanFace } from 'lucide-react';

const CAPABILITIES = [
  { id: 'attendance', label: 'Automatic attendance', Icon: ScanFace },
  { id: 'access', label: 'Membership-based access', Icon: CheckCircle2 },
  { id: 'multi', label: 'Multi-location connectivity', Icon: Building2 },
];

export default function BiometricSpotlight() {
  return (
    <section className="gl-section border-y border-[#E5E5E5] bg-[#F7F7F5]">
      <div className="gl-container flex flex-col gap-10">
        <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <p className="gl-kicker">Connected access</p>
            <h2 className="gl-h2 text-[#17171A]">From the entrance to your dashboard.</h2>
            <p className="gl-lead max-w-2xl text-[#62626A]">
              Connect supported biometric terminals with GymOS Connect to synchronize attendance
              and membership-based access.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
            {CAPABILITIES.map(({ id, label, Icon }) => (
              <div
                key={id}
                className="flex items-center gap-3 rounded-[6px] border border-[#E5E5E5] bg-white px-4 py-3 text-[14px] font-medium text-[#17171A]"
              >
                <Icon className="h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>

        <figure className="gl-media-frame bg-white">
          <img
            src="/landing/gymos-connect-flow.webp"
            alt="Workflow diagram connecting Biometric Terminal to GymOS Connect, GymOS Cloud, and the Attendance Dashboard"
            width="1280"
            height="440"
            loading="lazy"
            className="block h-auto w-full object-cover"
          />
        </figure>
      </div>
    </section>
  );
}
