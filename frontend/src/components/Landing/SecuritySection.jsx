import React from 'react';
import { Building2, Fingerprint, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { SECURITY_ITEMS } from './LandingData.js';

const ICONS = [Lock, ShieldCheck, Building2, KeyRound, Fingerprint];

export default function SecuritySection() {
  return (
    <section className="border-b border-[#E4DDE0] bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#C51D35]">
              Architecture & isolation
            </p>
            <h2 className="mt-3 text-3xl font-bold text-[#19191F] sm:text-4xl">
              Built with multi-tenant data boundaries from the ground up.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#62626D]">
              Every organization runs in an isolated tenant context with role-scoped portals,
              branch-level access rules, and subscription entitlement verification.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:col-span-7">
            {SECURITY_ITEMS.map((item, idx) => {
              const Icon = ICONS[idx % ICONS.length];
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-[#E4DDE0] bg-[#F9F7F4] p-5"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FBECEF] text-[#C51D35]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#19191F]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#62626D]">{item.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
