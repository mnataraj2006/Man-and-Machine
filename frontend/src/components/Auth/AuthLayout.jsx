import React from 'react';
import BrandLogo from '../Brand/BrandLogo.jsx';
import AuthBrandPanel from './AuthBrandPanel.jsx';
import AuthFooter from './AuthFooter.jsx';

export default function AuthLayout({
  children,
  tenantBrand = null,
  onNavigate = null,
  mobileBackHref = '/',
  mobileBackLabel = 'Website',
  maxWidthClass = 'max-w-[440px]',
}) {
  const go = (target, e) => {
    if (e) e.preventDefault();
    if (onNavigate) {
      onNavigate(target);
    } else {
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col justify-between selection:bg-[#D62E1F] selection:text-white"
      style={{
        backgroundColor: '#FFFFFF',
        color: '#0F172A',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      {/* Compact Mobile/Tablet Header (< 1024px) */}
      <header
        className="lg:hidden h-16 px-4 sm:px-6 border-b flex items-center justify-between sticky top-0 z-30"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0' }}
      >
        <a href="/" onClick={(e) => go('/', e)} className="inline-flex items-center">
          <BrandLogo
            variant="compact"
            theme="light"
            size="sm"
            tenantBrand={tenantBrand}
            subtitle=""
          />
        </a>
        {mobileBackLabel && (
          <a
            href={mobileBackHref}
            onClick={(e) => go(mobileBackHref, e)}
            className="text-[13px] font-medium hover:underline"
            style={{ color: '#64748B' }}
          >
            {mobileBackLabel}
          </a>
        )}
      </header>

      {/* Main Split View */}
      <main className="flex-1 w-full flex flex-col lg:flex-row">
        <AuthBrandPanel tenantBrand={tenantBrand} />

        <section
          className="flex-1 flex flex-col justify-between min-w-0"
          style={{ backgroundColor: '#FFFFFF' }}
        >
          <div className="flex-1 flex flex-col items-center justify-center px-5 py-8 sm:px-10 sm:py-12">
            <div className={`w-full ${maxWidthClass} flex flex-col gap-6`}>
              {children}
            </div>
          </div>

          <AuthFooter onNavigate={onNavigate} />
        </section>
      </main>
    </div>
  );
}
