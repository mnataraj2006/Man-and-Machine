import React from 'react';
import { StitchBrandMark } from './LandingHeader.jsx';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

export default function LandingFooter({ go, scrollToSection }) {
  return (
    <footer className="border-t border-[#E4E4E7] bg-[#FFFFFF]">
      <div className="gl-container grid grid-cols-1 gap-8 py-12 md:grid-cols-12 md:gap-10">
        <div className="flex flex-col gap-3 md:col-span-5">
          <button
            type="button"
            onClick={() => go('/')}
            aria-label="GymOS home"
            className="w-fit text-left cursor-pointer"
          >
            <StitchBrandMark size="sm" />
          </button>
          <p className="gl-body-sm max-w-xs text-[#71717A]">
            Gym management software built for modern fitness businesses.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
          <div className="flex flex-col gap-2.5">
            <h3 className="text-[12px] font-semibold text-[#19191D]">Product</h3>
            <ul className="flex flex-col gap-2 text-[13px] text-[#71717A]">
              <li>
                <button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#C51D35] cursor-pointer">
                  Features
                </button>
              </li>
              <li>
                <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-[#C51D35] cursor-pointer">
                  How It Works
                </button>
              </li>
              <li>
                <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-[#C51D35] cursor-pointer">
                  Pricing
                </button>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="text-[12px] font-semibold text-[#19191D]">Account</h3>
            <ul className="flex flex-col gap-2 text-[13px] text-[#71717A]">
              <li>
                <button type="button" onClick={() => go('/login')} className="hover:text-[#C51D35] cursor-pointer">
                  Sign In
                </button>
              </li>
              <li>
                <button type="button" onClick={() => go('/register-gym')} className="hover:text-[#C51D35] cursor-pointer">
                  Register Your Gym
                </button>
              </li>
              <li>
                <button type="button" onClick={() => go('/register-member')} className="hover:text-[#C51D35] cursor-pointer">
                  Join Your Gym
                </button>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="text-[12px] font-semibold text-[#19191D]">Support &amp; Legal</h3>
            <ul className="flex flex-col gap-2 text-[13px] text-[#71717A]">
              <li>
                <a href={`mailto:${DEFAULT_SAAS_BRAND.supportEmail}`} className="hover:text-[#C51D35]">
                  Support
                </a>
              </li>
              <li>
                <button type="button" onClick={() => go('/privacy')} className="hover:text-[#C51D35] cursor-pointer">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => go('/terms')} className="hover:text-[#C51D35] cursor-pointer">
                  Terms of Service
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <div className="border-t border-[#E4E4E7]">
        <div className="gl-container flex flex-col items-start justify-between gap-2 py-5 text-[12px] text-[#71717A] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.legalEntityName}. All rights reserved.</p>
          <p className="hidden sm:block">Multi-tenant gym management platform.</p>
        </div>
      </div>
    </footer>
  );
}
