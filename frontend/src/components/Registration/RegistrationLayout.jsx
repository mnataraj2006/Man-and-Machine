import React from 'react';
import { ArrowLeft, LifeBuoy } from 'lucide-react';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { SUPPORT_EMAIL } from './registrationConstants.js';

export default function RegistrationLayout({
  stepper,
  sidebar,
  children,
  onNavigate,
  showSidebar = true,
}) {
  const go = (path) => {
    if (onNavigate) onNavigate(path);
    else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F8F9FB] text-[#101828]"
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      <header className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => go('/')}
              className="flex items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] rounded"
            >
              <BrandLogo variant="light" size="sm" />
            </button>
            <span className="hidden sm:inline-block h-4 w-px bg-[#E4E7EC]" aria-hidden="true" />
            <span className="hidden sm:inline-block text-[13px] font-medium text-[#475467]">
              Gym registration
            </span>
          </div>

          <div className="flex items-center gap-4 text-[13px]">
            <button
              type="button"
              onClick={() => go('/')}
              className="hidden md:inline-flex items-center gap-1.5 font-medium text-[#475467] hover:text-[#101828] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to website
            </button>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="hidden sm:inline-flex items-center gap-1.5 font-medium text-[#475467] hover:text-[#101828] transition-colors"
            >
              <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />
              Support
            </a>
            <button
              type="button"
              onClick={() => go('/login')}
              className="font-medium text-[#475467] hover:text-[#101828] transition-colors"
            >
              Existing customer? <span className="text-[#D92D20] font-semibold">Sign in</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
        {stepper && <div className="mb-6 sm:mb-8">{stepper}</div>}

        {showSidebar && sidebar ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            <div className="lg:col-span-8 min-w-0">{children}</div>
            <aside className="lg:col-span-4 lg:sticky lg:top-24 min-w-0">{sidebar}</aside>
          </div>
        ) : (
          <div>{children}</div>
        )}
      </main>

      <footer className="border-t border-[#E4E7EC] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 text-[13px] text-[#667085]">
          <span>© {new Date().getFullYear()} GymOS. All rights reserved.</span>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => go('/terms')}
              className="hover:text-[#101828] transition-colors"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => go('/privacy')}
              className="hover:text-[#101828] transition-colors"
            >
              Privacy Policy
            </button>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="hover:text-[#101828] transition-colors"
            >
              Contact Support
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
