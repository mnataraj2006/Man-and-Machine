import React from 'react';
import { ArrowRight } from 'lucide-react';
import ProductShowcase from './ProductShowcase.jsx';

export default function LandingHero({ go, scrollToSection }) {
  return (
    <section id="product" className="gl-hero-backdrop border-b border-[#E4DDE0]">
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 sm:pb-24 sm:pt-16 lg:px-8 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left editorial headline & actions */}
          <div className="lg:col-span-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F3C5CE] bg-[#FBECEF] px-3 py-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#C51D35]" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#C51D35]">
                Built for modern gyms
              </span>
            </div>

            <h1 className="mt-5 text-4xl font-bold leading-[1.06] text-[#19191F] sm:text-5xl lg:text-[54px]">
              Run your gym.
              <span className="block text-[#C51D35]">Grow your business.</span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#62626D] sm:text-lg">
              One multi-tenant operating system for member subscriptions, GST-ready billing,
              ADMS biometric access control, trainer workflows, and multi-branch visibility.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="gl-btn-primary inline-flex items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-semibold"
              >
                Register your gym
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="gl-btn-secondary inline-flex items-center justify-center rounded-lg px-6 py-3 text-sm font-semibold"
              >
                Explore features
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-[#62626D]">
              <span>Already a member at a GymOS club?</span>
              <button
                type="button"
                onClick={() => go('/register-member')}
                className="inline-flex items-center gap-1 font-semibold text-[#C51D35] transition-colors hover:text-[#A8102A]"
              >
                Join your gym
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Right interactive product showcase */}
          <div className="lg:col-span-7">
            <ProductShowcase />
          </div>
        </div>
      </div>
    </section>
  );
}
