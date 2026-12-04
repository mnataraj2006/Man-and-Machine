import React from 'react';

export default function FinalCTA({ go, scrollToSection }) {
  return (
    <section className="cta-crimson-surface relative overflow-hidden">
      <div className="cta-geo-pattern py-stitch-section">
        <div className="px-stitch-margin mx-auto flex max-w-4xl flex-col items-center gap-5 text-center lg:gap-6">
          <h2 className="font-display text-display-lg-stitch text-balance text-white">
            Your gym deserves a better operating system.
          </h2>
          <p className="max-w-2xl font-body text-body-md-stitch text-pretty text-white/90 lg:text-body-lg-stitch">
            Bring your members, team, payments and daily operations together with GymOS.
          </p>
          <div className="flex w-full flex-col justify-center gap-3 pt-1 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 sm:pt-2">
            <button
              type="button"
              onClick={() => go('/register-gym')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] bg-white px-7 py-3.5 font-body text-[#19191F] transition-colors duration-150 hover:bg-[#FBECEF] sm:w-auto"
            >
              <span className="text-label-lg-stitch font-semibold">Register your gym →</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('pricing')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] border border-white/40 bg-transparent px-7 py-3.5 font-body text-white transition-colors duration-150 hover:bg-white/10 sm:w-auto"
            >
              <span className="text-label-lg-stitch font-semibold">View subscription plans</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
