import React from 'react';
import { Building2, CreditCard, Fingerprint, Repeat, Users } from 'lucide-react';
import { CORE_CAPABILITIES } from './LandingData.js';

const ICON_MAP = {
  members: Users,
  memberships: Repeat,
  biometric: Fingerprint,
  finance: CreditCard,
  branches: Building2,
};

export default function CapabilitiesStrip() {
  return (
    <section className="border-b border-[#E4DDE0] bg-white">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5 lg:gap-5">
          {CORE_CAPABILITIES.map((cap) => {
            const Icon = ICON_MAP[cap.id] || Users;
            return (
              <div
                key={cap.id}
                className="flex flex-col gap-2.5 rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-4 transition-colors hover:border-[#D2C7CB]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FBECEF] text-[#C51D35]">
                  <Icon className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-bold text-[#19191F]">{cap.title}</h2>
                <p className="text-xs leading-relaxed text-[#62626D]">{cap.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
