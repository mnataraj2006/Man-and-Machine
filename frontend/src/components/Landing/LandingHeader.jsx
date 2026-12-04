import React, { useState } from 'react';

export function StitchBrandMark({ size = 'md' }) {
  const isSm = size === 'sm';
  return (
    <span className="inline-flex items-center gap-2 sm:gap-2.5">
      <span
        className={`${
          isSm ? 'h-7 w-7' : 'h-7 w-7 lg:h-8 lg:w-8'
        } flex items-center justify-center rounded bg-[#19191F] shrink-0`}
      >
        <svg
          width={isSm ? 16 : 18}
          height={isSm ? 16 : 18}
          viewBox="0 0 18 18"
          fill="none"
          aria-hidden="true"
        >
          <rect x="2" y="2" width="6" height="6" rx="1.5" fill="#FFFFFF" />
          <rect x="10" y="2" width="6" height="6" rx="1.5" fill="#C51D35" />
          <rect x="2" y="10" width="6" height="6" rx="1.5" fill="#C51D35" />
          <rect x="10" y="10" width="6" height="6" rx="1.5" fill="#FFFFFF" fillOpacity="0.35" />
        </svg>
      </span>
      <span
        className={`font-headline tracking-tight ${
          isSm ? 'text-headline-sm-stitch' : 'text-headline-sm-stitch lg:text-headline-md-stitch'
        }`}
      >
        <span className="text-[#19191F]">Gym</span>
        <span className="text-[#C51D35]">OS</span>
      </span>
    </span>
  );
}

export default function LandingHeader({ go, scrollToSection }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (id) => {
    setMobileOpen(false);
    scrollToSection(id);
  };

  const handleRoute = (path) => {
    setMobileOpen(false);
    go(path);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#E4DDE0] bg-[#F9F7F4]/95">
      <div className="px-stitch-margin mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 lg:h-20 lg:gap-8">
        <button
          type="button"
          onClick={() => handleRoute('/')}
          aria-label="GymOS home"
          className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C51D35]"
        >
          <StitchBrandMark />
        </button>

        <nav aria-label="Primary navigation" className="hidden items-center gap-8 md:flex">
          <button
            type="button"
            onClick={() => handleNav('product')}
            className="font-body text-label-lg-stitch text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Product
          </button>
          <button
            type="button"
            onClick={() => handleNav('features')}
            className="font-body text-label-lg-stitch text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => handleNav('how-it-works')}
            className="font-body text-label-lg-stitch text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            How it works
          </button>
          <button
            type="button"
            onClick={() => handleNav('pricing')}
            className="font-body text-label-lg-stitch text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Pricing
          </button>
        </nav>

        {/* Desktop right actions */}
        <div className="hidden items-center gap-4 md:flex">
          <button
            type="button"
            onClick={() => handleRoute('/login')}
            className="px-3 py-2 font-body text-label-lg-stitch text-[#19191F] transition-colors duration-150 hover:text-[#C51D35]"
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => handleRoute('/register-gym')}
            className="inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#C51D35] px-5 py-2.5 font-body text-white transition-colors duration-150 ease-out hover:bg-[#A8102A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C51D35]"
          >
            <span className="text-label-lg-stitch">Get started</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>

        {/* Mobile right actions */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => handleRoute('/register-gym')}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#C51D35] px-3.5 py-2 font-body text-white transition-colors duration-150 hover:bg-[#A8102A]"
          >
            <span className="text-label-md-stitch">Get started</span>
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] border border-[#E4DDE0] bg-white text-[#19191F] transition-colors duration-150 hover:bg-[#FBECEF]"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {mobileOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {/* Expandable Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="px-stitch-margin flex flex-col gap-3 border-t border-[#E4DDE0] bg-white py-4 md:hidden"
        >
          <button
            type="button"
            onClick={() => handleNav('product')}
            className="py-2 text-left font-body text-title-md-stitch text-[#19191F]"
          >
            Product
          </button>
          <button
            type="button"
            onClick={() => handleNav('features')}
            className="py-2 text-left font-body text-title-md-stitch text-[#19191F]"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => handleNav('how-it-works')}
            className="py-2 text-left font-body text-title-md-stitch text-[#19191F]"
          >
            How it works
          </button>
          <button
            type="button"
            onClick={() => handleNav('pricing')}
            className="py-2 text-left font-body text-title-md-stitch text-[#19191F]"
          >
            Pricing
          </button>
          <div className="flex items-center justify-between border-t border-[#E4DDE0] pt-2">
            <button
              type="button"
              onClick={() => handleRoute('/login')}
              className="py-2 font-body text-title-md-stitch text-[#C51D35]"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => handleRoute('/register-member')}
              className="py-2 font-body text-body-sm-stitch text-[#62626D]"
            >
              Join your gym
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
