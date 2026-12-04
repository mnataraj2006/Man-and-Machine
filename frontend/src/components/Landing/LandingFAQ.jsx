import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LANDING_FAQS } from './LandingData.js';

export default function LandingFAQ() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section className="gl-section border-t border-[#E4DDE0] bg-white">
      <div className="gl-container flex max-w-3xl flex-col gap-8 lg:gap-10">
        <div className="flex flex-col gap-2 lg:hidden">
          <span className="gl-kicker">Enterprise control</span>
          <h2 className="gl-h2 text-[#19191F]">Built for serious businesses.</h2>
          <p className="gl-body-sm text-[#62626D]">
            Tenant-level data isolation, role-based permissions, branch-level access control, and
            subscription-based feature access.
          </p>
        </div>

        <div className="hidden flex-col gap-2.5 text-center lg:flex">
          <span className="gl-kicker">Questions &amp; answers</span>
          <h2 className="gl-h2 text-[#19191F]">Frequently asked questions</h2>
        </div>

        <h3 className="gl-h3 text-[#19191F] lg:hidden">Frequently asked questions</h3>

        <div className="divide-y divide-[#E4DDE0] border-y border-[#E4DDE0] bg-white">
          {LANDING_FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                  className="flex w-full items-center justify-between gap-4 py-4 text-left select-none lg:py-5"
                >
                  <span
                    className={`text-[15px] font-semibold lg:text-[16px] ${
                      isOpen ? 'text-[#C51D35]' : 'text-[#19191F]'
                    }`}
                  >
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-[#C51D35]' : 'text-[#62626D]'
                    }`}
                    strokeWidth={1.75}
                  />
                </button>
                <div className="gl-faq-content" data-open={isOpen ? 'true' : 'false'}>
                  <div className="gl-faq-inner">
                    <p className="gl-body pb-4 text-[#62626D] lg:pb-5">{faq.a}</p>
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
