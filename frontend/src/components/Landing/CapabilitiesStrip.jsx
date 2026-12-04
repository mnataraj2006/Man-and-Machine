import React from 'react';
import { Building2, Repeat, ScanFace, Users, Wallet } from 'lucide-react';
import { CORE_CAPABILITIES } from './LandingData.js';

const ICON_MAP = {
  members: Users,
  automation: Repeat,
  biometric: ScanFace,
  finance: Wallet,
  branches: Building2,
};

export default function CapabilitiesStrip() {
  return (
    <section id="product" className="border-b border-[#E4DDE0] bg-white">
      <div className="gl-container py-6 lg:py-7">
        <div className="grid grid-cols-1 divide-y divide-[#E4DDE0] lg:grid-cols-5 lg:divide-x lg:divide-y-0">
          {CORE_CAPABILITIES.map((cap, idx) => {
            const Icon = ICON_MAP[cap.id] || Users;
            return (
              <div
                key={cap.id}
                className={`flex items-center gap-3 py-3 lg:py-1 ${
                  idx === 0 ? 'lg:pr-5' : idx === CORE_CAPABILITIES.length - 1 ? 'lg:pl-5' : 'lg:px-5'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
                <span className="text-[14px] font-medium text-[#19191F]">{cap.title}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
