import React from 'react';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

export default function AuthFooter({ onNavigate }) {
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
    <footer
      className="w-full py-4 px-6 border-t text-[12px]"
      style={{
        backgroundColor: '#FFFFFF',
        borderColor: '#E2E8F0',
        color: '#64748B',
      }}
    >
      <div className="max-w-md mx-auto lg:max-w-none flex flex-col sm:flex-row items-center justify-between gap-2">
        <span>
          © {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.appName}. All rights reserved.
        </span>
        <div className="flex items-center gap-5">
          <a
            href="/terms"
            onClick={(e) => go('/terms', e)}
            className="hover:underline"
            style={{ color: '#64748B' }}
          >
            Terms
          </a>
          <a
            href="/privacy"
            onClick={(e) => go('/privacy', e)}
            className="hover:underline"
            style={{ color: '#64748B' }}
          >
            Privacy
          </a>
        </div>
      </div>
    </footer>
  );
}
