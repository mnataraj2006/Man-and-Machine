import React from 'react';
import { ONBOARDING_STEPS } from './LandingData.js';

export default function OnboardingSteps() {
  return (
    <section className="gl-section border-y border-[#E4DDE0] bg-white lg:border-y-0 lg:bg-[#F9F7F4]">
      <div className="gl-container flex flex-col gap-8 lg:gap-10">
        <div className="flex max-w-2xl flex-col gap-2">
          <span className="gl-kicker hidden lg:block">Onboarding</span>
          <h2 className="gl-h2 text-[#19191F]">Your gym. Up and running.</h2>
        </div>

        {/* Desktop 4-Column Architectural Cards */}
        <div className="hidden grid-cols-4 gap-5 lg:grid">
          {ONBOARDING_STEPS.map((step) => {
            const isRose = step.accent === 'rose';
            const numColor =
              step.accent === 'primary' || isRose ? 'text-[#C51D35]' : 'text-[#19191F]';
            return (
              <div
                key={step.num}
                className={`gl-card flex flex-col gap-3 p-6 ${
                  isRose ? 'border-[#C51D35]/25 bg-[#FBECEF]' : 'bg-white'
                }`}
              >
                <span className={`text-[18px] font-semibold tabular-nums ${numColor}`}>
                  {step.num}
                </span>
                <h3 className="text-[15px] font-semibold text-[#19191F]">{step.title}</h3>
                <p className="gl-body-sm text-[#62626D]">{step.detail}</p>
              </div>
            );
          })}
        </div>

        {/* Mobile Stacked Cards */}
        <div className="grid grid-cols-1 gap-3 lg:hidden">
          {ONBOARDING_STEPS.map((step) => {
            const isRose = step.accent === 'rose';
            const numColor =
              step.accent === 'primary' || isRose ? 'text-[#C51D35]' : 'text-[#19191F]';
            return (
              <div
                key={step.num}
                className={`gl-card flex items-start gap-3.5 p-4 ${
                  isRose ? 'border-[#C51D35]/25 bg-[#FBECEF]' : 'bg-[#F9F7F4]'
                }`}
              >
                <span className={`text-[16px] font-semibold tabular-nums ${numColor}`}>
                  {step.num}
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-[#19191F]">{step.title}</h3>
                  <p className="gl-body-sm mt-0.5 text-[#62626D]">{step.mobileDetail}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
