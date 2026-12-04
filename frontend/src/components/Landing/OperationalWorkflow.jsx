import React from 'react';
import { WORKFLOW_STAGES } from './LandingData.js';

export default function OperationalWorkflow() {
  return (
    <section id="how-it-works" className="py-stitch-section border-y border-[#E4DDE0] bg-white">
      <div className="px-stitch-margin mx-auto flex max-w-7xl flex-col gap-8 lg:gap-12">
        <div className="flex max-w-2xl flex-col gap-2 lg:gap-3">
          <span className="font-label text-label-md-stitch uppercase text-[#C51D35]">
            Connected operations
          </span>
          <h2 className="font-display text-display-lg-stitch text-[#19191F]">
            Everything works together.
          </h2>
          <p className="hidden font-body text-body-lg-stitch text-[#62626D] lg:block">
            Every step of your daily gym workflow flows into the next—with zero duplicate data
            entry.
          </p>
        </div>

        {/* Desktop 6-Stage Horizontal Connected Diagram */}
        <div className="relative hidden lg:block">
          <div
            className="absolute left-10 right-10 top-8 h-0.5 bg-[#E4DDE0]"
            aria-hidden="true"
          >
            <div className="h-full w-full bg-gradient-to-r from-[#C51D35] via-[#C51D35]/60 to-[#C51D35]" />
          </div>

          <div className="relative z-10 grid grid-cols-6 gap-4">
            {WORKFLOW_STAGES.map((item) => {
              const isStart = item.highlight === 'start';
              const isEnd = item.highlight === 'end';
              const boxClass = isEnd
                ? 'border-2 border-[#C51D35] bg-[#FBECEF]'
                : isStart
                  ? 'border-2 border-[#C51D35] bg-white'
                  : 'border border-[#C8C5CE] bg-white';
              const iconColor = isStart || isEnd ? 'text-[#C51D35]' : 'text-[#19191F]';

              return (
                <div key={item.stage} className="flex flex-col items-start gap-3">
                  <div
                    className={`flex h-16 w-16 items-center justify-center rounded-[16px] shadow-sm ${boxClass}`}
                  >
                    <span
                      className={`material-symbols-outlined text-[24px] ${iconColor}`}
                      aria-hidden="true"
                    >
                      {item.icon}
                    </span>
                  </div>
                  <span className="font-label text-label-md-stitch text-[#C51D35] tabular-nums">
                    {item.stage}
                  </span>
                  <h3 className="font-headline text-title-md-stitch text-[#19191F]">
                    {item.title}
                  </h3>
                  <p className="font-body text-body-sm-stitch text-[#62626D]">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Mobile Vertical Timeline */}
        <div className="flex flex-col gap-4 border-l-2 border-[#C51D35] pl-5 lg:hidden">
          {WORKFLOW_STAGES.map((item) => (
            <div key={item.stage}>
              <span className="font-label text-label-md-stitch text-[#C51D35] tabular-nums">
                {item.shortNum}
              </span>
              <h3 className="font-headline text-title-md-stitch text-[#19191F]">{item.title}</h3>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
