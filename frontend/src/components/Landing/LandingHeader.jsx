import React, { useEffect, useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';

export function StitchBrandMark({ size = 'md' }) {
  const isSm = size === 'sm';
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={`${
          isSm ? 'h-6 w-6' : 'h-7 w-7'
        } flex shrink-0 items-center justify-center rounded-[4px] bg-[#19191D]`}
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
        <span className="text-[#19191D]">Gym</span>
        <span className="text-[#C51D35]">OS</span>
      </span>
    </span>
  );
}

const NAV_ITEMS = [
  { id: 'features', label: 'Features' },
  { id: 'how-it-works', label: 'How It Works' },
  { id: 'pricing', label: 'Pricing' },
];

export default function LandingHeader({ go, scrollToSection }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('');

  useEffect(() => {
    const ids = NAV_ITEMS.map((i) => i.id);
    const elements = ids.map((id) => document.getElementById(id)).filter(Boolean);
    if (!elements.length || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: '-35% 0px -55% 0px' }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const handleNav = (id) => {
    setMobileOpen(false);
    setActiveSection(id);
    scrollToSection(id);
  };

  const handleRoute = (path) => {
    setMobileOpen(false);
    go(path);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#E4E4E7] bg-[#FFFFFF]/98 backdrop-blur-sm">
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
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-1 text-[14px] font-medium transition-colors duration-150 cursor-pointer ${
                  isActive ? 'text-[#19191D]' : 'text-[#71717A] hover:text-[#19191D]'
                }`}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[2px] h-[2px] rounded-full bg-[#C51D35]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden items-center gap-5 md:flex">
          <button
            type="button"
            onClick={() => handleRoute('/login')}
            className="px-1 py-2 text-[14px] font-medium text-[#19191D] transition-colors duration-150 hover:text-[#C51D35] cursor-pointer"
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
            className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[#E4E4E7] bg-white text-[#19191D] transition-colors duration-150 hover:bg-[#F4F3EF]"
          >
            {mobileOpen ? <X className="h-4 w-4" strokeWidth={1.75} /> : <Menu className="h-4 w-4" strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="gl-container flex flex-col gap-1 border-t border-[#E4E4E7] bg-white py-4 md:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className="py-2.5 text-left text-[15px] font-medium text-[#19191D]"
            >
              {item.label}
            </button>
          ))}
          <div className="mt-2 flex items-center justify-between border-t border-[#E4E4E7] pt-3">
            <button
              type="button"
              onClick={() => handleRoute('/login')}
              className="py-1.5 text-[14px] font-medium text-[#19191D] hover:text-[#C51D35]"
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
