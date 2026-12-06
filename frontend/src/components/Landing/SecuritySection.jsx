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
    <section className="gl-section bg-[#FFFFFF]">
      <div className="gl-container flex flex-col gap-8">
        <h2 className="gl-h2 text-[#141820]">Your business. Your data. Your control.</h2>

        <div className="grid grid-cols-1 divide-y divide-[#DCE2E9] border-y border-[#DCE2E9] md:grid-cols-3 md:divide-x md:divide-y-0">
          {TRUST_ITEMS.map(({ id, title, detail, Icon }) => (
            <div key={id} className="flex flex-col gap-2 py-6 md:px-6 md:first:pl-0 md:last:pr-0">
              <Icon className="h-4 w-4 text-[#C8102E]" strokeWidth={1.75} aria-hidden="true" />
              <h3 className="text-[15px] font-semibold text-[#141820]">{title}</h3>
              <p className="gl-body-sm text-[#64748B]">{detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
