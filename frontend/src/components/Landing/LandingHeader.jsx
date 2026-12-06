import React, { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';

export function StitchBrandMark({ size = 'md' }) {
  const isSm = size === 'sm';
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={`${
          isSm ? 'h-6 w-6' : 'h-7 w-7'
        } flex shrink-0 items-center justify-center rounded-[4px] bg-[#17171A]`}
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
      <span className={`font-semibold tracking-tight ${isSm ? 'text-[17px]' : 'text-[19px]'}`}>
        <span className="text-[#17171A]">Gym</span>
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
    <header className="sticky top-0 z-40 border-b border-[#E5E5E5] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="gl-container flex h-16 items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => handleRoute('/')}
          aria-label="GymOS home"
          className="rounded-[4px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C51D35] cursor-pointer"
        >
          <StitchBrandMark />
        </button>

        <nav aria-label="Primary navigation" className="hidden items-center gap-8 md:flex">
          <button
            type="button"
            onClick={() => handleNav('features')}
            className="text-[14px] font-medium text-[#62626A] transition-colors duration-150 hover:text-[#17171A] cursor-pointer"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => handleNav('how-it-works')}
            className="text-[14px] font-medium text-[#62626A] transition-colors duration-150 hover:text-[#17171A] cursor-pointer"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav('pricing')}
            className="text-[14px] font-medium text-[#62626A] transition-colors duration-150 hover:text-[#17171A] cursor-pointer"
          >
            Pricing
          </button>
        </nav>

        <div className="hidden items-center gap-4 md:flex">
          <button
            type="button"
            onClick={() => handleRoute('/login')}
            className="px-2 py-2 text-[14px] font-medium text-[#17171A] transition-colors duration-150 hover:text-[#C51D35] cursor-pointer"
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
            className="gl-btn-primary h-9 px-3 text-[13px]"
          >
            <span>Register Your Gym</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[#E5E5E5] bg-white text-[#17171A] transition-colors duration-150 hover:bg-[#F7F7F5]"
          >
            {mobileOpen ? <X className="h-4 w-4" strokeWidth={1.75} /> : <Menu className="h-4 w-4" strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="gl-container flex flex-col gap-1 border-t border-[#E5E5E5] bg-white py-4 md:hidden"
        >
          <button
            type="button"
            onClick={() => handleNav('features')}
            className="py-2.5 text-left text-[15px] font-medium text-[#17171A]"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => handleNav('how-it-works')}
            className="py-2.5 text-left text-[15px] font-medium text-[#17171A]"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav('pricing')}
            className="py-2.5 text-left text-[15px] font-medium text-[#17171A]"
          >
            Pricing
          </button>
          <div className="mt-2 flex items-center justify-between border-t border-[#E5E5E5] pt-3">
            <button
              type="button"
              onClick={() => handleRoute('/login')}
              className="py-1.5 text-[14px] font-medium text-[#17171A] hover:text-[#C51D35]"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleRoute('/register-gym')}
              className="py-1.5 text-[14px] font-semibold text-[#C51D35]"
            >
              Register Your Gym →
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
