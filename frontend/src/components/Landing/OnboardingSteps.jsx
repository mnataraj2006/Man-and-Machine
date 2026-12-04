import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { ONBOARDING_STEPS } from './LandingData.js';

export default function OnboardingSteps({ go }) {
  return (
    <section className="border-b border-[#E4DDE0] bg-[#F3EFEB] py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-[#C51D35]">
              Fast onboarding
            </p>
            <h2 className="mt-3 text-3xl font-bold text-[#19191F] sm:text-4xl">
              From registration to running your gym.
            </h2>
          </div>
          <button
            type="button"
            onClick={() => go('/register-gym')}
            className="gl-btn-primary inline-flex w-fit items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold"
          >
            Start gym setup
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {ONBOARDING_STEPS.map((step) => (
            <div
              key={step.number}
              className="gl-shadow-card flex flex-col justify-between rounded-2xl border border-[#E4DDE0] bg-white p-6"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="gl-mono text-xs font-bold text-[#C51D35]">STEP {step.number}</span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FBECEF] text-[#C51D35]">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-[#19191F]">{step.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#62626D]">{step.description}</p>
              </div>

              <div className="mt-6 rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] px-3.5 py-2.5">
                <p className="text-[11px] font-semibold text-[#19191F]">{step.caption}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
