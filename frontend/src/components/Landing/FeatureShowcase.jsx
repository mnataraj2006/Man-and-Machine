import React from 'react';
import { ArrowRight } from 'lucide-react';

export default function FeatureShowcase() {
  return (
    <section id="features" className="gl-section bg-[#FFFFFF]">
      <div className="gl-container flex flex-col gap-14 lg:gap-20">
        <header className="max-w-xl space-y-2.5">
          <h2 className="gl-h2 text-[#17171A]">Everything your gym needs.</h2>
          <p className="gl-lead text-[#62626A]">
            Less administration. More time for your business.
          </p>
        </header>

        {/* Feature 1 — Member Management */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-3 lg:col-span-4">
            <p className="gl-kicker">Member management</p>
            <h3 className="gl-h2 text-[#17171A]">Every member, organized.</h3>
            <p className="gl-body text-[#62626A]">
              Manage memberships, renewals and member records in seconds.
            </p>
          </div>
          <div className="lg:col-span-8">
            <figure className="gl-media-frame">
              <img
                src="/landing/member-management.webp"
                alt="GymOS member management interface showing member profiles, membership plans, renewal dates, and status"
                width="1200"
                height="800"
                loading="lazy"
                className="block h-auto w-full object-cover"
              />
            </figure>
          </div>
        </div>

        {/* Feature 2 — Payments & Finance */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="order-2 lg:order-1 lg:col-span-8">
            <figure className="gl-media-frame">
              <img
                src="/landing/finance-dashboard.webp"
                alt="GymOS financial dashboard showing monthly revenue chart in INR, payment methods, and recent invoices"
                width="1200"
                height="800"
                loading="lazy"
                className="block h-auto w-full object-cover"
              />
            </figure>
          </div>
          <div className="order-1 space-y-3 lg:order-2 lg:col-span-4">
            <p className="gl-kicker">Payments &amp; finance</p>
            <h3 className="gl-h2 text-[#17171A]">Know where every rupee goes.</h3>
            <p className="gl-body text-[#62626A]">
              Track payments, invoices, expenses and revenue.
            </p>
          </div>
        </div>

        {/* Feature 3 — Biometric Attendance */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-3 lg:col-span-4">
            <p className="gl-kicker">Biometric attendance</p>
            <h3 className="gl-h2 text-[#17171A]">Smarter gym access.</h3>
            <p className="gl-body text-[#62626A]">
              Connect supported biometric devices to attendance and membership eligibility.
            </p>
          </div>
          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12 lg:col-span-8">
            <figure className="gl-media-frame sm:col-span-4">
              <img
                src="/landing/biometric-terminal.webp"
                alt="Supported wall-mounted facial recognition biometric access terminal"
                width="720"
                height="720"
                loading="lazy"
                className="block aspect-square h-auto w-full object-cover"
              />
            </figure>
            <div className="hidden items-center justify-center sm:col-span-1 sm:flex" aria-hidden="true">
              <ArrowRight className="h-5 w-5 text-[#C51D35]" strokeWidth={1.75} />
            </div>
            <figure className="gl-media-frame sm:col-span-7">
              <img
                src="/landing/biometric-attendance.webp"
                alt="GymOS live biometric attendance log synchronized from connected facial recognition terminals"
                width="1200"
                height="800"
                loading="lazy"
                className="block h-auto w-full object-cover"
              />
            </figure>
          </div>
        </div>

        {/* Feature 4 — Staff & Branches */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="order-2 lg:order-1 lg:col-span-8">
            <figure className="gl-media-frame">
              <img
                src="/landing/branch-management.webp"
                alt="GymOS multi-branch overview showing location revenue, active members, and staff assignments"
                width="1200"
                height="800"
                loading="lazy"
                className="block h-auto w-full object-cover"
              />
            </figure>
          </div>
          <div className="order-1 space-y-3 lg:order-2 lg:col-span-4">
            <p className="gl-kicker">Staff &amp; branches</p>
            <h3 className="gl-h2 text-[#17171A]">Stay in control as you grow.</h3>
            <p className="gl-body text-[#62626A]">
              Manage trainers, employees and gym locations from one dashboard.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
