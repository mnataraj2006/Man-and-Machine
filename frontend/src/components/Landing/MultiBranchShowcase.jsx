import React from 'react';

export default function MultiBranchShowcase() {
  return (
    <section className="gl-section hidden border-y border-[#E4DDE0] bg-white lg:block">
      <div className="gl-container flex flex-col gap-10">
        <div className="flex items-end justify-between gap-8">
          <div className="flex max-w-2xl flex-col gap-2.5">
            <span className="gl-kicker">Built to scale</span>
            <h2 className="gl-h2 text-[#19191F]">One gym or many. Stay in control.</h2>
            <p className="gl-lead text-[#62626D]">
              Whether you run a single neighborhood gym or a multi-city fitness chain, GymOS
              centralizes branch performance, member distribution, revenue summaries, and team
              management.
            </p>
          </div>
          <span className="gl-label text-[#62626D]">Illustrative multi-branch summary</span>
        </div>

        <div className="grid grid-cols-12 gap-6 rounded-[10px] border border-[#E4DDE0] bg-[#F9F7F4] p-6">
          <div className="col-span-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 rounded-[8px] bg-[#19191F] p-5 text-white">
              <span className="text-[12px] font-medium text-[#C8C5CE]">
                Consolidated Revenue (All Branches)
              </span>
              <span className="text-[28px] font-semibold tracking-tight text-white tabular-nums">
                ₹18,45,200
              </span>
              <span className="text-[12px] text-[#C8C5CE]">
                3 active branches · 1,284 active members
              </span>
            </div>

            <div className="flex flex-col gap-3 rounded-[8px] border border-[#E4DDE0] bg-white p-5">
              <span className="text-[14px] font-semibold text-[#19191F]">Member distribution</span>
              <div className="flex flex-col gap-2.5">
                <div>
                  <div className="mb-1 flex justify-between text-[12px]">
                    <span className="text-[#19191F]">Indiranagar</span>
                    <span className="font-medium tabular-nums">48% (612)</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F9F7F4]">
                    <div className="h-1.5 w-1/2 rounded-full bg-[#C51D35]" />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[12px]">
                    <span className="text-[#19191F]">Koramangala</span>
                    <span className="font-medium tabular-nums">32% (418)</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F9F7F4]">
                    <div className="h-1.5 w-1/3 rounded-full bg-[#19191F]" />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[12px]">
                    <span className="text-[#19191F]">HSR Layout</span>
                    <span className="font-medium tabular-nums">20% (254)</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F9F7F4]">
                    <div className="h-1.5 w-1/5 rounded-full bg-[#C8C5CE]" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-span-8 flex flex-col justify-between gap-6 rounded-[8px] border border-[#E4DDE0] bg-white p-6">
            <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-4">
              <div>
                <h3 className="text-[16px] font-semibold text-[#19191F]">
                  Branch Performance &amp; Team Overview
                </h3>
                <p className="gl-body-sm mt-0.5 text-[#62626D]">
                  Compare monthly revenue, renewals, and assigned staff per branch
                </p>
              </div>
              <span className="rounded-[4px] bg-[#FBECEF] px-2.5 py-1 text-[11px] font-medium text-[#C51D35]">
                Centralized Owner View
              </span>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="flex flex-col gap-1.5 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="text-[13px] font-semibold text-[#19191F]">Indiranagar</span>
                <span className="text-[20px] font-semibold text-[#C51D35] tabular-nums">
                  ₹9,12,400
                </span>
                <span className="gl-body-sm text-[#62626D]">12 staff · 94% renewal rate</span>
              </div>
              <div className="flex flex-col gap-1.5 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="text-[13px] font-semibold text-[#19191F]">Koramangala</span>
                <span className="text-[20px] font-semibold text-[#19191F] tabular-nums">
                  ₹6,08,200
                </span>
                <span className="gl-body-sm text-[#62626D]">8 staff · 91% renewal rate</span>
              </div>
              <div className="flex flex-col gap-1.5 rounded-[6px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="text-[13px] font-semibold text-[#19191F]">HSR Layout</span>
                <span className="text-[20px] font-semibold text-[#19191F] tabular-nums">
                  ₹3,24,600
                </span>
                <span className="gl-body-sm text-[#62626D]">6 staff · 89% renewal rate</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
