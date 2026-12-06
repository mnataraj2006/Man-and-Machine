import React from 'react';
import { Building2, Layers, ShieldCheck } from 'lucide-react';

const TRUST_ITEMS = [
  {
    id: 'workspaces',
    title: 'Separate gym workspaces',
    detail: 'Your business data stays within your authorized workspace.',
    Icon: Layers,
  },
  {
    id: 'access',
    title: 'Controlled staff access',
    detail: 'Give each team member the appropriate permissions.',
    Icon: ShieldCheck,
  },
  {
    id: 'operations',
    title: 'Connected operations',
    detail: 'Manage your locations, devices and daily activities together.',
    Icon: Building2,
  },
];

export default function SecuritySection() {
  return (
    <section className="gl-section border-y border-[#E5E5E5] bg-[#F7F7F5]">
      <div className="gl-container flex flex-col gap-8">
        <h2 className="gl-h2 text-[#17171A]">Your business. Your data. Your control.</h2>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {TRUST_ITEMS.map(({ id, title, detail, Icon }) => (
            <div key={id} className="gl-card flex flex-col gap-2.5 bg-white p-6">
              <Icon className="h-4 w-4 text-[#C51D35]" strokeWidth={1.75} aria-hidden="true" />
              <h3 className="text-[15px] font-semibold text-[#17171A]">{title}</h3>
              <p className="gl-body-sm text-[#62626A]">{detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
