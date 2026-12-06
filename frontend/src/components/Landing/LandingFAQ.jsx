import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LANDING_FAQS } from './LandingData.js';

export default function LandingFAQ() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section className="gl-section bg-[#FFFFFF]">
      <div className="gl-container flex max-w-3xl flex-col gap-8">
        <h2 className="gl-h2 text-center text-[#17171A]">Frequently asked questions.</h2>

        <div className="divide-y divide-[#E5E5E5] border-y border-[#E5E5E5] bg-white">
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
                      isOpen ? 'text-[#C51D35]' : 'text-[#17171A]'
                    }`}
                  >
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-[#C51D35]' : 'text-[#62626A]'
                    }`}
                    strokeWidth={1.75}
                  />
                </button>
                <div className="gl-faq-content" data-open={isOpen ? 'true' : 'false'}>
                  <div className="gl-faq-inner">
                    <p className="gl-body pb-4 text-[#62626A] lg:pb-5">{faq.a}</p>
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
