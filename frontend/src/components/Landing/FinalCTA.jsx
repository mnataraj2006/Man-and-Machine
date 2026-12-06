import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function FinalCTA({ go }) {
  return (
    <section className="gl-section border-t border-[#E5E5E5] bg-[#F7F7F5]">
      <div className="gl-container flex max-w-2xl flex-col items-center gap-4 text-center">
        <span className="h-1 w-10 rounded-full bg-[#C51D35]" aria-hidden="true" />
        <h2 className="gl-h2 text-balance text-[#17171A]">
          <span className="block">Spend less time managing.</span>
          <span className="block">More time growing.</span>
        </h2>
        <p className="gl-lead text-[#62626A]">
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
    </section>
  );
}
