import React from 'react';
import { ONBOARDING_STEPS } from './LandingData.js';

export default function OnboardingSteps() {
  return (
    <section className="py-stitch-section border-y border-[#E4DDE0] bg-white lg:border-y-0 lg:bg-[#F9F7F4]">
      <div className="px-stitch-margin mx-auto flex max-w-7xl flex-col gap-8 lg:gap-12">
        <div className="flex max-w-2xl flex-col gap-2 lg:gap-3">
          <span className="hidden font-label text-label-md-stitch uppercase text-[#C51D35] lg:block">
            Onboarding
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Your gym. Up and running.
          </h2>
        </div>

        {/* Desktop 4-Column Cards */}
        <div className="hidden grid-cols-4 gap-6 lg:grid">
          {ONBOARDING_STEPS.map((step) => {
            const isRose = step.accent === 'rose';
            const numColor =
              step.accent === 'primary' || isRose ? 'text-[#C51D35]' : 'text-[#19191F]';
            return (
              <div
                key={step.num}
                className={`flex flex-col gap-4 rounded-[16px] border p-6 ${
                  isRose
                    ? 'border-[#C51D35]/25 bg-[#FBECEF]'
                    : 'border-[#E4DDE0] bg-white'
                }`}
              >
                <span className={`font-display text-display-lg-stitch tabular-nums ${numColor}`}>
                  {step.num}
                </span>
                <h3 className="font-headline text-title-md-stitch text-[#19191F]">{step.title}</h3>
                <p className="font-body text-body-md-stitch text-[#62626D]">{step.detail}</p>
              </div>
            );
          })}
        </div>

        {/* Mobile Stacked Numbered Cards */}
        <div className="grid grid-cols-1 gap-4 lg:hidden">
          {ONBOARDING_STEPS.map((step) => {
            const isRose = step.accent === 'rose';
            const numColor =
              step.accent === 'primary' || isRose ? 'text-[#C51D35]' : 'text-[#19191F]';
            return (
              <div
                key={step.num}
                className={`flex items-start gap-4 rounded-[16px] border p-5 ${
                  isRose
                    ? 'border-[#C51D35]/25 bg-[#FBECEF]'
                    : 'border-[#E4DDE0] bg-[#F9F7F4]'
                }`}
              >
                <span className={`font-display text-headline-lg-stitch tabular-nums ${numColor}`}>
                  {step.num}
                </span>
                <div>
                  <h3 className="font-headline text-title-md-stitch text-[#19191F]">{step.title}</h3>
                  <p className="font-body text-body-sm-stitch text-[#62626D]">
                    {step.mobileDetail}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
