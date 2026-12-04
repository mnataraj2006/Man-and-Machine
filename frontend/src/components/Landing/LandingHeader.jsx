import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import BrandLogo from '../Brand/BrandLogo.jsx';

const NAV_LINKS = [
  { label: 'Product', id: 'product' },
  { label: 'Features', id: 'features' },
  { label: 'How it works', id: 'workflow' },
  { label: 'Pricing', id: 'pricing' },
];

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
    <header className="sticky top-0 z-40 border-b border-[#E4DDE0] bg-[#F9F7F4]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => handleRoute('/')}
          className="flex items-center gap-2 rounded-lg py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C51D35]"
          aria-label="GymOS home"
        >
          <BrandLogo variant="horizontal" theme="light" size="sm" />
        </button>

        <nav className="hidden items-center gap-7 md:flex" aria-label="Primary">
          {NAV_LINKS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className="text-sm font-medium text-[#62626D] transition-colors hover:text-[#19191F] focus:outline-none focus-visible:text-[#C51D35]"
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <button
            type="button"
            onClick={() => handleRoute('/login')}
            className="rounded-lg px-3.5 py-2 text-sm font-semibold text-[#19191F] transition-colors hover:bg-[#F3EFEB]"
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => handleRoute('/register-gym')}
            className="gl-btn-primary rounded-lg px-4 py-2 text-sm font-semibold"
          >
            Get started
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E4DDE0] bg-white text-[#19191F] transition-colors hover:bg-[#F3EFEB] md:hidden"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-[#E4DDE0] bg-white px-4 py-4 shadow-lg md:hidden">
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-[#19191F] transition-colors hover:bg-[#F3EFEB]"
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-2.5 border-t border-[#E4DDE0] pt-4">
            <button
              type="button"
              onClick={() => handleRoute('/login')}
              className="gl-btn-secondary w-full rounded-lg px-4 py-2.5 text-center text-sm font-semibold"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => handleRoute('/register-gym')}
              className="gl-btn-primary w-full rounded-lg px-4 py-2.5 text-center text-sm font-semibold"
            >
              Get started
            </button>
            <button
              type="button"
              onClick={() => handleRoute('/register-member')}
              className="w-full py-1.5 text-center text-xs font-medium text-[#62626D] hover:text-[#C51D35]"
            >
              Join your gym as a member
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
