import React, { useState } from 'react';
import { LANDING_FAQS } from './LandingData.js';

export default function LandingFAQ() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section className="py-stitch-section border-t border-[#E4DDE0] bg-white">
      <div className="px-stitch-margin mx-auto flex max-w-4xl flex-col gap-8 lg:gap-10">
        {/* Mobile Enterprise Control Lead-in (matches mobile Stitch screen) */}
        <div className="flex flex-col gap-2 lg:hidden">
          <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
            Enterprise control
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Built for serious businesses.
          </h2>
          <p className="font-body text-body-sm-stitch text-[#62626D]">
            Tenant-level data isolation, role-based permissions, branch-level access control, and
            subscription-based feature access.
          </p>
        </div>

        {/* Desktop Centered Heading */}
        <div className="hidden flex-col gap-3 text-center lg:flex">
          <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
            Questions &amp; answers
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Frequently asked questions
          </h2>
        </div>

        {/* Mobile Subheading */}
        <h3 className="font-headline text-headline-md-stitch text-[#19191F] lg:hidden">
          Frequently asked questions
        </h3>

        {/* Accordion Group */}
        <div className="divide-y divide-[#E4DDE0] border-y border-[#E4DDE0] bg-white">
          {LANDING_FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                  className="flex w-full items-center justify-between gap-4 py-4 text-left select-none lg:py-6"
                >
                  <span
                    className={`font-headline text-title-md-stitch lg:text-title-lg-stitch ${
                      isOpen ? 'text-[#C51D35]' : 'text-[#19191F]'
                    }`}
                  >
                    {faq.q}
                  </span>
                  <span
                    className={`material-symbols-outlined shrink-0 text-[20px] transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-[#C51D35]' : 'text-[#62626D]'
                    }`}
                    aria-hidden="true"
                  >
                    expand_more
                  </span>
                </button>
                <div className="stitch-faq-content" data-open={isOpen ? 'true' : 'false'}>
                  <div className="stitch-faq-inner">
                    <p className="pb-4 font-body text-body-sm-stitch text-[#62626D] lg:pb-6 lg:text-body-md-stitch">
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
