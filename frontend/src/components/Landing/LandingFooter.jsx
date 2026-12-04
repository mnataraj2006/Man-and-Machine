import React from 'react';
import BrandLogo from '../Brand/BrandLogo.jsx';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

export default function LandingFooter({ go, scrollToSection }) {
  return (
    <footer className="border-t border-[#E4DDE0] bg-[#F9F7F4] py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <button
              type="button"
              onClick={() => go('/')}
              className="inline-flex items-center text-left focus:outline-none"
              aria-label="GymOS home"
            >
              <BrandLogo variant="horizontal" theme="light" size="sm" />
            </button>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#62626D]">
              Multi-tenant gym management software for memberships, GST invoicing, ADMS biometric
              access control, and multi-branch operations.
            </p>
            <p className="mt-3 text-xs text-[#62626D]">
              Support:{' '}
              <a
                href={`mailto:${DEFAULT_SAAS_BRAND.supportEmail}`}
                className="font-semibold text-[#19191F] hover:text-[#C51D35]"
              >
                {DEFAULT_SAAS_BRAND.supportEmail}
              </a>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#19191F]">Product</p>
              <ul className="mt-3 space-y-2.5 text-sm text-[#62626D]">
                <li>
                  <button type="button" onClick={() => scrollToSection('product')} className="hover:text-[#C51D35]">
                    Overview
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#C51D35]">
                    Features
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => scrollToSection('workflow')} className="hover:text-[#C51D35]">
                    How it works
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-[#C51D35]">
                    Pricing
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#19191F]">Access</p>
              <ul className="mt-3 space-y-2.5 text-sm text-[#62626D]">
                <li>
                  <button type="button" onClick={() => go('/login')} className="hover:text-[#C51D35]">
                    Sign in
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => go('/register-gym')} className="hover:text-[#C51D35]">
                    Register your gym
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => go('/register-member')} className="hover:text-[#C51D35]">
                    Join your gym
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#19191F]">Legal</p>
              <ul className="mt-3 space-y-2.5 text-sm text-[#62626D]">
                <li>
                  <button type="button" onClick={() => go('/terms')} className="hover:text-[#C51D35]">
                    Terms of Service
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => go('/privacy')} className="hover:text-[#C51D35]">
                    Privacy Policy
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-2 border-t border-[#E4DDE0] pt-6 text-xs text-[#62626D] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.legalEntityName}. All rights reserved.</p>
          <p>{DEFAULT_SAAS_BRAND.subtitle}</p>
        </div>
      </div>
    </footer>
  );
}
