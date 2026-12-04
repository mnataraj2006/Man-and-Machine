import React from 'react';
import { ArrowRight } from 'lucide-react';
import ProductShowcase from './ProductShowcase.jsx';

export default function LandingHero({ go, scrollToSection }) {
  return (
    <section className="border-b border-[#E4DDE0] bg-[#F9F7F4]">
      <div className="gl-container grid grid-cols-1 items-center gap-10 pb-16 pt-12 lg:grid-cols-12 lg:gap-12 lg:pb-24 lg:pt-16">
        <div className="flex flex-col gap-5 lg:col-span-5">
          <p className="gl-kicker">Operating system for modern gyms</p>

          <h1 className="gl-h1 text-balance">
            <span className="block text-[#19191F]">Run your gym.</span>
            <span className="block text-[#C51D35]">Grow your business.</span>
          </h1>

          <p className="gl-lead max-w-md text-pretty text-[#62626D]">
            Manage members, memberships, payments, biometric attendance and your entire gym
            business from one connected platform.
          </p>

          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => go('/register-gym')}
              className="gl-btn-primary h-11 w-full px-5 sm:w-auto"
            >
              <span>Register your gym</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="gl-btn-secondary h-11 w-full px-5 sm:w-auto"
            >
              <span>Explore features</span>
            </button>
          </div>

          <p className="gl-body-sm pt-1 text-[#62626D]">
            Already a gym member?{' '}
            <button
              type="button"
              onClick={() => go('/register-member')}
              className="font-medium text-[#19191F] underline decoration-[#C8C5CE] underline-offset-4 transition-colors duration-150 hover:text-[#C51D35] hover:decoration-[#C51D35]"
            >
              Join your gym
            </button>
          </p>
        </div>

        <div className="lg:col-span-7">
          <ProductShowcase />
        </div>
      </div>
    </section>
  );
}
