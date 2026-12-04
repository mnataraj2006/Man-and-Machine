import React from 'react';
import {
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  CreditCard,
  ScanFace,
  UserPlus,
} from 'lucide-react';
import { WORKFLOW_STAGES } from './LandingData.js';

const STAGE_ICONS = [UserPlus, ClipboardCheck, CreditCard, ScanFace, CheckSquare, BarChart3];

export default function OperationalWorkflow() {
  return (
    <section id="how-it-works" className="gl-section border-y border-[#E4DDE0] bg-white">
      <div className="gl-container flex flex-col gap-10 lg:gap-12">
        <div className="flex max-w-2xl flex-col gap-2.5">
          <span className="gl-kicker">Connected operations</span>
          <h2 className="gl-h2 text-[#19191F]">Everything works together.</h2>
          <p className="gl-lead hidden text-[#62626D] lg:block">
            Every step of your daily gym workflow flows into the next—with zero duplicate data
            entry.
          </p>
        </div>

        {/* Desktop 6-Stage Architectural Grid */}
        <div className="hidden grid-cols-6 gap-6 border-t border-[#E4DDE0] pt-8 lg:grid">
          {WORKFLOW_STAGES.map((item, idx) => {
            const Icon = STAGE_ICONS[idx % STAGE_ICONS.length];
            return (
              <div key={item.num} className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#C51D35] tabular-nums">
                    {item.num}
                  </span>
                  <Icon className="h-4 w-4 text-[#62626D]" strokeWidth={1.75} />
                </div>
                <h3 className="text-[15px] font-semibold text-[#19191F]">{item.title}</h3>
                <p className="gl-body-sm text-[#62626D]">{item.detail}</p>
              </div>
            );
          })}
        </div>

        {/* Mobile Vertical Timeline */}
        <div className="flex flex-col gap-4 border-l border-[#C51D35] pl-4 lg:hidden">
          {WORKFLOW_STAGES.map((item) => (
            <div key={item.num} className="flex items-baseline gap-3">
              <span className="text-[12px] font-semibold text-[#C51D35] tabular-nums">
                {item.num}
              </span>
              <h3 className="text-[15px] font-semibold text-[#19191F]">{item.title}</h3>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
