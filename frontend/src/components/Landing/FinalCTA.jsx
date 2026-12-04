import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function FinalCTA({ go, scrollToSection }) {
  return (
    <section className="bg-gradient-to-br from-[#C51D35] to-[#A8102A] py-16 text-white sm:py-20">
      <div className="mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
        <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Your gym deserves a better operating system.
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-white/90">
          Bring memberships, GST billing, ADMS biometric attendance, trainers, and multi-branch
          reporting into one clean SaaS platform.
        </p>

        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => go('/register-gym')}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-bold text-[#C51D35] shadow-sm transition-colors hover:bg-[#F9F7F4]"
          >
            Register your gym
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('pricing')}
            className="inline-flex items-center justify-center rounded-lg border border-white/40 bg-white/10 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/20"
          >
            View subscription plans
          </button>
        </div>
      </div>
    </section>
  );
}
