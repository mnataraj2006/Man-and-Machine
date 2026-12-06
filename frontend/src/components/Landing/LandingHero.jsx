import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function LandingHero({ go, scrollToSection }) {
  return (
    <section className="bg-[#FFFFFF]">
      <div className="gl-container grid grid-cols-1 items-center gap-10 pb-14 pt-10 lg:grid-cols-12 lg:gap-12 lg:pb-20 lg:pt-14">
        <div className="flex flex-col gap-5 lg:col-span-5">
          <p className="gl-kicker">Gym management software</p>

          <h1 className="gl-h1 text-balance text-[#17171A]">
            <span className="block">Your gym.</span>
            <span className="block text-[#C51D35]">One powerful platform.</span>
          </h1>

          <p className="gl-lead max-w-md text-pretty text-[#62626A]">
            Manage memberships, payments, attendance and your team — all in one place.
          </p>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <button
              type="button"
              onClick={() => go('/register-gym')}
              className="gl-btn-primary h-11 px-5"
            >
              <span>Register Your Gym</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('pricing')}
              className="text-[14px] font-medium text-[#17171A] underline decoration-[#D4D4D8] underline-offset-4 transition-colors duration-150 hover:text-[#C51D35] hover:decoration-[#C51D35] cursor-pointer"
            >
              View Pricing
            </button>
          </div>

          <p className="gl-body-sm pt-1 text-[#62626A]">
            Joining an existing gym?{' '}
            <button
              type="button"
              onClick={() => go('/register-member')}
              className="font-medium text-[#17171A] underline decoration-[#D4D4D8] underline-offset-4 transition-colors duration-150 hover:text-[#C51D35] hover:decoration-[#C51D35] cursor-pointer"
            >
              Join your gym →
            </button>
          </p>
        </div>

        <div className="lg:col-span-7">
          <figure className="gl-media-frame">
            <img
              src="/landing/hero-composition.webp"
              alt="GymOS Admin Dashboard on desktop paired with the mobile Member Portal and a connected biometric facial recognition terminal"
              width="1240"
              height="860"
              loading="eager"
              fetchPriority="high"
              className="block h-auto w-full object-cover"
            />
          </figure>
        </div>
      </div>
    </section>
  );
}
