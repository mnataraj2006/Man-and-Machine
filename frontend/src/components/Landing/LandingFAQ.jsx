import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LANDING_FAQS } from './LandingData.js';

export default function LandingFAQ() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section className="border-b border-[#E4DDE0] bg-[#F3EFEB] py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#C51D35]">
            Common questions
          </p>
          <h2 className="mt-3 text-3xl font-bold text-[#19191F] sm:text-4xl">
            Frequently asked questions
          </h2>
          <p className="mt-3 text-base text-[#62626D]">
            Key details on multi-branch setups, ADMS biometric support, portals, and plans.
          </p>
        </div>

        <div className="mt-10 grid gap-4 lg:grid-cols-2">
          {LANDING_FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={faq.q}
                className={`rounded-2xl border bg-white transition-colors ${
                  isOpen ? 'border-[#C51D35]' : 'border-[#E4DDE0]'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                >
                  <span className="text-sm font-bold text-[#19191F] sm:text-base">{faq.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-[#C51D35]' : 'text-[#62626D]'
                    }`}
                  />
                </button>
                <div className="gl-accordion-content" data-open={isOpen ? 'true' : 'false'}>
                  <div className="gl-accordion-inner">
                    <p className="border-t border-[#E4DDE0] px-5 py-4 text-sm leading-relaxed text-[#62626D]">
                      {faq.a}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
