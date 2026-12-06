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
    <section id="how-it-works" className="gl-section bg-[#FFFFFF]">
      <div className="gl-container flex flex-col gap-10">
        <div className="space-y-2">
          <p className="gl-kicker">How it works</p>
          <h2 className="gl-h2 text-[#141820]">Get your gym up and running.</h2>
        </div>

        <div className="relative grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
          <div
            className="pointer-events-none absolute left-0 right-0 top-5 hidden h-px bg-[#DCE2E9] md:block"
            aria-hidden="true"
          />

          {STEPS.map(({ num, title, detail, Icon }) => (
            <div key={num} className="relative flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="relative z-10 inline-flex h-10 w-10 items-center justify-center rounded-[6px] border border-[#DCE2E9] bg-[#FFFFFF] text-[13px] font-semibold tabular-nums text-[#C8102E]">
                  {num}
                </span>
                <Icon className="h-4 w-4 text-[#64748B]" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h3 className="gl-h3 text-[#141820]">{title}</h3>
              <p className="gl-body-sm max-w-xs text-[#64748B]">{detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
