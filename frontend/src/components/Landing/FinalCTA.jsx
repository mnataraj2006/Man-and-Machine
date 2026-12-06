import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function FinalCTA({ go }) {
  return (
    <section className="gl-section bg-[#FFFFFF]">
      <div className="gl-container">
        <div className="gl-obsidian-grid flex flex-col items-center gap-4 rounded-[8px] bg-[#141820] px-6 py-12 text-center sm:px-12 lg:py-16">
          <span className="h-1 w-10 rounded-full bg-[#C8102E]" aria-hidden="true" />
          <h2 className="gl-h2 text-balance text-[#FFFFFF]">
            <span className="block">Spend less time managing.</span>
            <span className="block">More time growing.</span>
          </h2>
          <p className="gl-lead max-w-xl text-[#CBD5E1]">
            Bring your entire gym business together with GymOS.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => go('/register-gym')}
              className="gl-btn-primary h-11 px-6"
            >
              <span>Register Your Gym</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
