import React from 'react';
import ProductShowcase from './ProductShowcase.jsx';

export default function LandingHero({ go, scrollToSection }) {
  return (
    <section className="arch-grid-bg relative overflow-hidden border-b border-[#E4DDE0]">
      <div className="hero-crimson-glow">
        <div className="px-stitch-margin mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 pb-12 pt-10 lg:grid-cols-12 lg:gap-10 lg:pb-20 lg:pt-16">
          {/* Left Editorial Copy */}
          <div className="flex flex-col gap-4 lg:col-span-5 lg:gap-6">
            <p className="font-label text-label-md-stitch uppercase tracking-wider text-[#C51D35] lg:tracking-widest">
              THE OPERATING SYSTEM FOR MODERN GYMS
            </p>

            <h1 className="font-display text-display-hero-stitch text-balance">
              <span className="block text-[#19191F]">Run your gym.</span>
              <span className="block text-[#C51D35]">Grow your business.</span>
            </h1>

            <p className="max-w-md font-body text-body-md-stitch text-pretty text-[#62626D] lg:text-body-lg-stitch">
              Manage members, memberships, payments, biometric attendance and your entire gym
              business from one beautifully connected platform.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 lg:pt-2">
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#C51D35] px-5 py-3.5 font-body text-white transition-colors duration-150 ease-out hover:bg-[#A8102A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C51D35] sm:w-auto lg:px-6"
              >
                <span className="text-label-lg-stitch">Register your gym →</span>
              </button>

              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] border border-[#C8C5CE] bg-white px-5 py-3.5 font-body text-[#19191F] transition-colors duration-150 ease-out hover:border-[#C51D35] hover:bg-[#FBECEF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C51D35] sm:w-auto lg:px-6"
              >
                <span className="text-label-lg-stitch">Explore features</span>
              </button>
            </div>

            <p className="pt-1 font-body text-body-sm-stitch text-[#62626D]">
              Already a gym member?{' '}
              <button
                type="button"
                onClick={() => go('/register-member')}
                className="font-medium text-[#19191F] underline decoration-[#C8C5CE] underline-offset-4 transition-colors duration-150 hover:text-[#C51D35] hover:decoration-[#C51D35]"
              >
                Join your gym.
              </button>
            </p>
          </div>

          {/* Right Software Dashboard Preview */}
          <div className="lg:col-span-7">
            <ProductShowcase />
          </div>
        </div>
      </div>
    </section>
  );
}
