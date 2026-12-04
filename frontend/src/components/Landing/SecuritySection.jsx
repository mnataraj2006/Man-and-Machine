import React from 'react';
import { Building2, Layers, MapPin, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { SECURITY_CARDS } from './LandingData.js';

const ICON_MAP = {
  isolation: Layers,
  rbac: ShieldCheck,
  branch: MapPin,
  entitlements: SlidersHorizontal,
};

export default function SecuritySection() {
  return (
    <section className="gl-section hidden bg-[#F9F7F4] lg:block">
      <div className="gl-container grid grid-cols-12 items-start gap-12">
        <div className="col-span-5 flex flex-col gap-3">
          <span className="gl-kicker">Architecture &amp; governance</span>
          <h2 className="gl-h2 text-[#19191F]">Built for serious businesses.</h2>
          <p className="gl-lead text-[#62626D]">
            GymOS separates every gym tenant, branch, and staff role with clear operational
            boundaries.
          </p>
        </div>

        <div className="col-span-7 grid grid-cols-2 gap-4">
          {SECURITY_CARDS.map((item) => {
            const Icon = ICON_MAP[item.id] || Layers;
            return (
              <div key={item.id} className="gl-card flex flex-col gap-2 bg-white p-5">
                <Icon className="h-4 w-4 text-[#C51D35]" strokeWidth={1.75} />
                <h3 className="text-[15px] font-semibold text-[#19191F]">{item.title}</h3>
                <p className="gl-body-sm text-[#62626D]">{item.detail}</p>
              </div>
            );
          })}

          <div className="gl-card col-span-2 flex items-start gap-3.5 bg-white p-5">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} />
            <div>
              <h3 className="text-[15px] font-semibold text-[#19191F]">
                Centralized business management
              </h3>
              <p className="gl-body-sm mt-1 text-[#62626D]">
                Oversee revenue, member growth, attendance, and staff operations across your entire
                business from one owner dashboard.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
