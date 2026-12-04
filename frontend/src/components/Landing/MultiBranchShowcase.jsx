import React from 'react';

export default function MultiBranchShowcase() {
  return (
    <section className="py-stitch-section hidden border-y border-[#E4DDE0] bg-white lg:block">
      <div className="px-stitch-margin mx-auto flex max-w-7xl flex-col gap-10">
        <div className="flex items-end justify-between gap-8">
          <div className="flex max-w-2xl flex-col gap-3">
            <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
              Built to scale
            </span>
            <h2 className="font-display text-display-lg-stitch text-[#19191F]">
              One gym or many. Stay in control.
            </h2>
            <p className="font-body text-body-lg-stitch text-[#62626D]">
              Whether you run a single neighborhood gym or a multi-city fitness chain, GymOS
              centralizes branch performance, member distribution, revenue summaries, and team
              management.
            </p>
          </div>
          <span className="font-label text-label-md-stitch text-[#62626D]">
            Illustrative multi-branch summary
          </span>
        </div>

        <div className="grid grid-cols-12 gap-6 rounded-[24px] border border-[#E4DDE0] bg-[#F9F7F4] p-6 shadow-sm">
          <div className="col-span-4 flex flex-col gap-4">
            <div className="flex flex-col gap-2 rounded-[16px] bg-[#19191F] p-6 text-white">
              <span className="font-label text-label-md-stitch text-[#C8C5CE]">
                Consolidated Revenue (All Branches)
              </span>
              <span className="font-headline text-headline-lg-stitch text-white tabular-nums">
                ₹18,45,200
              </span>
              <span className="font-body text-body-sm-stitch text-[#C8C5CE]">
                3 active branches · 1,284 active members
              </span>
            </div>

            <div className="flex flex-col gap-3 rounded-[16px] border border-[#E4DDE0] bg-white p-5">
              <span className="font-title text-title-md-stitch text-[#19191F]">
                Member distribution
              </span>
              <div className="flex flex-col gap-2.5">
                <div>
                  <div className="mb-1 flex justify-between text-body-sm-stitch">
                    <span className="text-[#19191F]">Indiranagar</span>
                    <span className="font-medium tabular-nums">48% (612)</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#F9F7F4]">
                    <div className="h-2 w-1/2 rounded-full bg-[#C51D35]" />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-body-sm-stitch">
                    <span className="text-[#19191F]">Koramangala</span>
                    <span className="font-medium tabular-nums">32% (418)</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#F9F7F4]">
                    <div className="h-2 w-1/3 rounded-full bg-[#19191F]" />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-body-sm-stitch">
                    <span className="text-[#19191F]">HSR Layout</span>
                    <span className="font-medium tabular-nums">20% (254)</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#F9F7F4]">
                    <div className="h-2 w-1/5 rounded-full bg-[#C8C5CE]" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-span-8 flex flex-col justify-between gap-6 rounded-[16px] border border-[#E4DDE0] bg-white p-6">
            <div className="flex items-center justify-between border-b border-[#E4DDE0] pb-4">
              <div>
                <h3 className="font-headline text-title-lg-stitch text-[#19191F]">
                  Branch Performance &amp; Team Overview
                </h3>
                <p className="font-body text-body-sm-stitch text-[#62626D]">
                  Compare monthly revenue, renewals, and assigned staff per branch
                </p>
              </div>
              <span className="rounded-[8px] bg-[#FBECEF] px-3 py-1 font-label text-label-md-stitch text-[#C51D35]">
                Centralized Owner View
              </span>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="font-title text-title-md-stitch text-[#19191F]">Indiranagar</span>
                <span className="font-headline text-headline-md-stitch text-[#C51D35] tabular-nums">
                  ₹9,12,400
                </span>
                <span className="font-body text-body-sm-stitch text-[#62626D]">
                  12 staff · 94% renewal rate
                </span>
              </div>
              <div className="flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="font-title text-title-md-stitch text-[#19191F]">Koramangala</span>
                <span className="font-headline text-headline-md-stitch text-[#19191F] tabular-nums">
                  ₹6,08,200
                </span>
                <span className="font-body text-body-sm-stitch text-[#62626D]">
                  8 staff · 91% renewal rate
                </span>
              </div>
              <div className="flex flex-col gap-2 rounded-[12px] border border-[#E4DDE0] bg-[#F9F7F4] p-4">
                <span className="font-title text-title-md-stitch text-[#19191F]">HSR Layout</span>
                <span className="font-headline text-headline-md-stitch text-[#19191F] tabular-nums">
                  ₹3,24,600
                </span>
                <span className="font-body text-body-sm-stitch text-[#62626D]">
                  6 staff · 89% renewal rate
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
