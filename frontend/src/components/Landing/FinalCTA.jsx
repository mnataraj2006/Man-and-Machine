import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function FinalCTA({ go, scrollToSection }) {
  return (
    <section className="gl-section bg-[#A8102A]">
      <div className="gl-container flex max-w-3xl flex-col items-center gap-5 text-center">
        <h2 className="gl-h2 text-balance text-white">
          Your gym deserves a better operating system.
        </h2>
        <p className="gl-lead max-w-2xl text-pretty text-white/90">
          Bring your members, team, payments and daily operations together with GymOS.
        </p>
        <div className="flex w-full flex-col justify-center gap-3 pt-1 sm:w-auto sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => go('/register-gym')}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-white px-6 text-[14px] font-medium text-[#19191F] transition-colors duration-150 hover:bg-[#FBECEF] sm:w-auto"
          >
            <span>Register your gym</span>
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('pricing')}
            className="inline-flex h-11 w-full items-center justify-center rounded-[6px] border border-white/40 bg-transparent px-6 text-[14px] font-medium text-white transition-colors duration-150 hover:bg-white/10 sm:w-auto"
          >
            <span>View subscription plans</span>
          </button>
        </div>
      </div>
    </section>
  );
}
