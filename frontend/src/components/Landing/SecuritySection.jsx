import React from 'react';
import { SECURITY_CARDS } from './LandingData.js';

export default function SecuritySection() {
  return (
    <section className="py-stitch-section bg-[#F9F7F4] hidden lg:block">
      <div className="px-stitch-margin mx-auto grid max-w-7xl grid-cols-12 items-start gap-10">
        <div className="col-span-5 flex flex-col gap-3">
          <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
            Architecture &amp; governance
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Built for serious businesses.
          </h2>
          <p className="font-body text-body-lg-stitch text-[#62626D]">
            GymOS separates every gym tenant, branch, and staff role with clear operational
            boundaries.
          </p>
        </div>

        <div className="col-span-7 grid grid-cols-2 gap-4">
          {SECURITY_CARDS.map((item) => (
            <div
              key={item.title}
              className="flex flex-col gap-2 rounded-[16px] border border-[#E4DDE0] bg-white p-6"
            >
              <span
                className="material-symbols-outlined text-[20px] text-[#C51D35]"
                aria-hidden="true"
              >
                {item.icon}
              </span>
              <h3 className="font-headline text-title-md-stitch text-[#19191F]">{item.title}</h3>
              <p className="font-body text-body-sm-stitch text-[#62626D]">{item.detail}</p>
            </div>
          ))}

          <div className="col-span-2 flex items-center gap-4 rounded-[16px] border border-[#E4DDE0] bg-white p-6">
            <span
              className="material-symbols-outlined shrink-0 text-[24px] text-[#C51D35]"
              aria-hidden="true"
            >
              corporate_fare
            </span>
            <div>
              <h3 className="font-headline text-title-md-stitch text-[#19191F]">
                Centralized business management
              </h3>
              <p className="font-body text-body-sm-stitch text-[#62626D]">
                Oversee revenue, member growth, attendance, and staff operations across your entire
                business from one owner dashboard.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
