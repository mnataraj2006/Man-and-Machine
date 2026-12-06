import React from 'react';
import { CreditCard, ScanFace, TrendingUp, Users } from 'lucide-react';

const BENEFITS = [
  { id: 'members', label: 'Manage members', Icon: Users },
  { id: 'attendance', label: 'Automate attendance', Icon: ScanFace },
  { id: 'payments', label: 'Simplify payments', Icon: CreditCard },
  { id: 'grow', label: 'Grow your business', Icon: TrendingUp },
];

export default function CapabilitiesStrip() {
  return (
    <section aria-label="Core benefits" className="border-y border-[#E5E5E5] bg-[#F7F7F5]">
      <div className="gl-container grid grid-cols-2 gap-4 py-5 md:grid-cols-4 md:gap-6">
        {BENEFITS.map(({ id, label, Icon }) => (
          <div key={id} className="flex items-center gap-2.5 text-[14px] font-medium text-[#17171A]">
            <Icon className="h-4 w-4 shrink-0 text-[#C51D35]" strokeWidth={1.75} aria-hidden="true" />
            <span>{label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
