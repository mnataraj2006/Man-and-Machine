import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LANDING_FAQS } from './LandingData.js';

export default function LandingFAQ() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section className="gl-section border-t border-[#DCE2E9] bg-[#F1F4F8]">
      <div className="gl-container flex max-w-3xl flex-col gap-8">
        <h2 className="gl-h2 text-center text-[#141820]">Frequently asked questions.</h2>

        <div className="divide-y divide-[#DCE2E9] rounded-[8px] border border-[#DCE2E9] bg-[#FFFFFF] px-5 sm:px-7">
          {LANDING_FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                  className="flex w-full items-center justify-between gap-4 py-4 text-left select-none cursor-pointer lg:py-5"
                >
                  <span
                    className={`text-[15px] font-semibold lg:text-[16px] ${
                      isOpen ? 'text-[#C8102E]' : 'text-[#141820]'
                    }`}
                  >
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-[#C8102E]' : 'text-[#64748B]'
                    }`}
                    strokeWidth={1.75}
                  />
                </button>
                <div className="gl-faq-content" data-open={isOpen ? 'true' : 'false'}>
                  <div className="gl-faq-inner">
                    <p className="gl-body pb-4 text-[#64748B] lg:pb-5">{faq.a}</p>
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
