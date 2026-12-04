import React from 'react';
import { CORE_CAPABILITIES } from './LandingData.js';

export default function CapabilitiesStrip() {
  return (
    <section id="product" className="border-b border-[#E4DDE0] bg-white">
      <div className="px-stitch-margin mx-auto max-w-7xl py-6 lg:py-8">
        <div className="flex flex-col gap-3 lg:grid lg:grid-cols-5 lg:gap-6">
          {CORE_CAPABILITIES.map((cap) => (
            <div key={cap.title} className="flex items-center gap-3 py-1 lg:py-0">
              <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-[#E4DDE0] bg-[#F9F7F4] lg:flex">
                <span className="material-symbols-outlined text-[20px] text-[#C51D35]" aria-hidden="true">
                  {cap.icon}
                </span>
              </span>
              <span
                className="material-symbols-outlined text-[20px] text-[#C51D35] lg:hidden"
                aria-hidden="true"
              >
                {cap.icon}
              </span>
              <span className="font-title text-title-md-stitch text-[#19191F]">{cap.title}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
