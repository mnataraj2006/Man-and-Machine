import React, { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';

export function StitchBrandMark({ size = 'md' }) {
  const isSm = size === 'sm';
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={`${
          isSm ? 'h-6 w-6' : 'h-7 w-7'
        } flex shrink-0 items-center justify-center rounded-[4px] bg-[#19191F]`}
      >
        <svg
          width={isSm ? 14 : 16}
          height={isSm ? 14 : 16}
          viewBox="0 0 18 18"
          fill="none"
          aria-hidden="true"
        >
          <rect x="2" y="2" width="6" height="6" rx="1" fill="#FFFFFF" />
          <rect x="10" y="2" width="6" height="6" rx="1" fill="#C51D35" />
          <rect x="2" y="10" width="6" height="6" rx="1" fill="#C51D35" />
          <rect x="10" y="10" width="6" height="6" rx="1" fill="#FFFFFF" fillOpacity="0.35" />
        </svg>
      </span>
      <span
        className={`font-semibold tracking-tight ${isSm ? 'text-[17px]' : 'text-[19px]'}`}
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
      <div className="gl-container flex h-16 items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => handleRoute('/')}
          aria-label="GymOS home"
          className="rounded-[4px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C51D35]"
        >
          <StitchBrandMark />
        </button>

        <nav aria-label="Primary navigation" className="hidden items-center gap-8 md:flex">
          <button
            type="button"
            onClick={() => handleNav('product')}
            className="text-[14px] font-medium text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Product
          </button>
          <button
            type="button"
            onClick={() => handleNav('features')}
            className="text-[14px] font-medium text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => handleNav('how-it-works')}
            className="text-[14px] font-medium text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav('pricing')}
            className="text-[14px] font-medium text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Pricing
          </button>
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <button
            type="button"
            onClick={() => handleRoute('/register-member')}
            className="rounded-[6px] px-2.5 py-2 text-[13px] font-medium text-[#62626D] transition-colors duration-150 hover:text-[#19191F]"
          >
            Join Your Gym
          </button>
          <button
            type="button"
            onClick={() => handleRoute('/login')}
            className="rounded-[6px] px-3 py-2 text-[14px] font-medium text-[#19191F] transition-colors duration-150 hover:text-[#C51D35]"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => handleRoute('/register-gym')}
            className="gl-btn-primary h-9 px-4"
          >
            <span>Register Your Gym</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => handleRoute('/register-gym')}
            className="gl-btn-primary h-9 px-3.5 text-[13px]"
          >
            <span>Register Your Gym</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[#E4DDE0] bg-white text-[#19191F] transition-colors duration-150 hover:bg-[#FBECEF]"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="gl-container flex flex-col gap-2 border-t border-[#E4DDE0] bg-white py-4 md:hidden"
        >
          <button
            type="button"
            onClick={() => handleNav('product')}
            className="py-2 text-left text-[15px] font-medium text-[#19191F]"
          >
            Product
          </button>
          <button
            type="button"
            onClick={() => handleNav('features')}
            className="py-2 text-left text-[15px] font-medium text-[#19191F]"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => handleNav('how-it-works')}
            className="py-2 text-left text-[15px] font-medium text-[#19191F]"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav('pricing')}
            className="py-2 text-left text-[15px] font-medium text-[#19191F]"
          >
            Pricing
          </button>
          <div className="flex items-center justify-between border-t border-[#E4DDE0] pt-3">
            <button
              type="button"
              onClick={() => handleRoute('/login')}
              className="py-1.5 text-[14px] font-medium text-[#C51D35]"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleRoute('/register-member')}
              className="py-1.5 text-[13px] font-medium text-[#62626D]"
            >
              Join Your Gym
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
