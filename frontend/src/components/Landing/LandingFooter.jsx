import React from 'react';
import { StitchBrandMark } from './LandingHeader.jsx';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

export default function LandingFooter({ go, scrollToSection }) {
  return (
    <footer className="border-t border-[#E4DDE0] bg-white">
      <div className="px-stitch-margin mx-auto grid max-w-7xl grid-cols-1 gap-6 py-10 lg:grid-cols-12 lg:gap-10 lg:py-16">
        <div className="flex flex-col gap-4 lg:col-span-5">
          <button
            type="button"
            onClick={() => go('/')}
            aria-label="GymOS home"
            className="w-fit text-left"
          >
            <StitchBrandMark size="sm" />
          </button>
          <p className="max-w-sm font-body text-body-sm-stitch text-[#62626D]">
            The all-in-one, multi-tenant gym management operating system for independent gyms,
            fitness studios, and multi-branch chains.
          </p>
        </div>

        <div className="hidden flex-col gap-3 lg:col-span-2 lg:flex">
          <h3 className="font-label text-label-md-stitch uppercase text-[#19191F]">Platform</h3>
          <ul className="flex flex-col gap-2.5">
            <li>
              <button
                type="button"
                onClick={() => scrollToSection('product')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Product
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Features
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => scrollToSection('pricing')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Pricing
              </button>
            </li>
          </ul>
        </div>

        <div className="hidden flex-col gap-3 lg:col-span-2 lg:flex">
          <h3 className="font-label text-label-md-stitch uppercase text-[#19191F]">Get Started</h3>
          <ul className="flex flex-col gap-2.5">
            <li>
              <button
                type="button"
                onClick={() => go('/login')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Sign in
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => go('/register-gym')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Register your gym
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => go('/register-member')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Join your gym
              </button>
            </li>
          </ul>
        </div>

        <div className="hidden flex-col gap-3 lg:col-span-3 lg:flex">
          <h3 className="font-label text-label-md-stitch uppercase text-[#19191F]">
            Support &amp; Legal
          </h3>
          <ul className="flex flex-col gap-2.5">
            <li>
              <a
                href={`mailto:${DEFAULT_SAAS_BRAND.supportEmail}`}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Support Center
              </a>
            </li>
            <li>
              <button
                type="button"
                onClick={() => go('/privacy')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Privacy Policy
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => go('/terms')}
                className="font-body text-body-sm-stitch text-[#62626D] hover:text-[#C51D35]"
              >
                Terms of Service
              </button>
            </li>
          </ul>
        </div>

        {/* Mobile 2-column compact link grid */}
        <div className="grid grid-cols-2 gap-4 font-body text-body-sm-stitch text-[#62626D] lg:hidden">
          <button type="button" onClick={() => scrollToSection('product')} className="text-left">
            Product
          </button>
          <button type="button" onClick={() => scrollToSection('features')} className="text-left">
            Features
          </button>
          <button type="button" onClick={() => scrollToSection('pricing')} className="text-left">
            Pricing
          </button>
          <button type="button" onClick={() => go('/login')} className="text-left">
            Sign in
          </button>
          <button type="button" onClick={() => go('/register-gym')} className="text-left">
            Register your gym
          </button>
          <button type="button" onClick={() => go('/register-member')} className="text-left">
            Join your gym
          </button>
          <button type="button" onClick={() => go('/terms')} className="text-left">
            Terms of Service
          </button>
          <button type="button" onClick={() => go('/privacy')} className="text-left">
            Privacy Policy
          </button>
        </div>
      </div>

      <div className="border-t border-[#E4DDE0]">
        <div className="px-stitch-margin mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 py-6 sm:flex-row sm:items-center">
          <p className="font-body text-body-sm-stitch text-[#62626D]">
            © {new Date().getFullYear()} {DEFAULT_SAAS_BRAND.legalEntityName}. All rights reserved.
          </p>
          <p className="hidden font-body text-body-sm-stitch text-[#62626D] sm:block">
            Multi-tenant SaaS for modern fitness businesses.
          </p>
        </div>
      </div>
    </footer>
  );
}
