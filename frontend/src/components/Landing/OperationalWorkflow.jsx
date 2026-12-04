import React from 'react';
import { WORKFLOW_STEPS } from './LandingData.js';

export default function OperationalWorkflow() {
  return (
    <section id="workflow" className="border-b border-[#E4DDE0] bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#C51D35]">
            Operational workflow
          </p>
          <h2 className="mt-3 text-3xl font-bold text-[#19191F] sm:text-4xl">
            From walk-in inquiry to real-time business reporting.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-[#62626D]">
            A structured, end-to-end daily loop that keeps front-desk staff, trainers, finance,
            and biometric access synchronized automatically.
          </p>
        </div>

        {/* Connected horizontal steps on desktop, clean vertical timeline on mobile */}
        <div className="relative mt-14">
          <div
            className="absolute left-0 right-0 top-6 hidden h-px bg-[#E4DDE0] lg:block"
            aria-hidden="true"
          />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-6 lg:gap-4">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="relative flex flex-col rounded-2xl border border-[#E4DDE0] bg-[#F9F7F4] p-5 lg:border-0 lg:bg-transparent lg:p-0"
              >
                <div className="relative z-10 flex h-12 w-12 items-center justify-center rounded-xl border border-[#F3C5CE] bg-[#FBECEF] text-sm font-bold text-[#C51D35] shadow-xs">
                  {item.step}
                </div>
                <h3 className="mt-4 text-base font-bold text-[#19191F]">{item.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#62626D]">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
