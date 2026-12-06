import React from 'react';
import { Building2, CreditCard, PlayCircle } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Choose your plan',
    detail: 'Select the subscription that fits your gym.',
    Icon: CreditCard,
  },
  {
    num: '02',
    title: 'Set up your gym',
    detail: 'Add your branches, staff and memberships.',
    Icon: Building2,
  },
  {
    num: '03',
    title: 'Start managing',
    detail: 'Connect your devices and run daily operations.',
    Icon: PlayCircle,
  },
];

export default function OnboardingSteps() {
  return (
    <section id="how-it-works" className="gl-section border-y border-[#E5E5E5] bg-[#F7F7F5]">
      <div className="gl-container flex flex-col gap-10">
        <h2 className="gl-h2 text-[#17171A]">Get your gym up and running.</h2>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {STEPS.map(({ num, title, detail, Icon }) => (
            <div
              key={num}
              className="gl-card flex flex-col gap-3 bg-white p-6"
            >
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-semibold tabular-nums text-[#C51D35]">
                  {num}
                </span>
                <Icon className="h-4 w-4 text-[#62626A]" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h3 className="gl-h3 text-[#17171A]">{title}</h3>
              <p className="gl-body-sm text-[#62626A]">{detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
