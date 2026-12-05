import React from 'react';
import { Check } from 'lucide-react';

const STEPS = [
  { num: 1, code: '01', label: 'Choose plan' },
  { num: 2, code: '02', label: 'Gym details' },
  { num: 3, code: '03', label: 'Owner account' },
  { num: 4, code: '04', label: 'Review & pay' },
];

export default function RegistrationStepper({ currentStep, onStepClick }) {
  const currentMeta = STEPS.find((s) => s.num === currentStep) || STEPS[0];

  return (
    <nav aria-label="Registration progress">
      {/* Mobile compact indicator */}
      <div className="sm:hidden rounded-lg border border-[#E4E7EC] bg-white px-4 py-3">
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-semibold text-[#101828]">
            {currentMeta.code} — {currentMeta.label}
          </span>
          <span className="text-[#667085]">Step {currentStep} of 4</span>
        </div>
        <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#E4E7EC] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#D92D20] transition-all duration-200"
            style={{ width: `${(currentStep / 4) * 100}%` }}
          />
        </div>
      </div>

      {/* Desktop connected progress stepper */}
      <ol className="hidden sm:flex items-center w-full">
        {STEPS.map((s, idx) => {
          const isCompleted = s.num < currentStep;
          const isCurrent = s.num === currentStep;
          const canNavigate = isCompleted && typeof onStepClick === 'function';

          return (
            <li
              key={s.num}
              className={`flex items-center ${idx < STEPS.length - 1 ? 'flex-1' : ''}`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              <button
                type="button"
                disabled={!canNavigate}
                onClick={() => canNavigate && onStepClick(s.num)}
                className={`group flex items-center gap-2.5 rounded-md py-1 pr-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20] ${
                  canNavigate ? 'cursor-pointer hover:text-[#101828]' : 'cursor-default'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold transition-colors ${
                    isCompleted
                      ? 'border-[#15803D] bg-[#ECFDF3] text-[#15803D]'
                      : isCurrent
                        ? 'border-[#D92D20] bg-[#D92D20] text-white'
                        : 'border-[#D0D5DD] bg-white text-[#667085]'
                  }`}
                >
                  {isCompleted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : s.code}
                </span>
                <span
                  className={`text-[13px] whitespace-nowrap ${
                    isCurrent
                      ? 'font-semibold text-[#101828]'
                      : isCompleted
                        ? 'font-medium text-[#475467] group-hover:text-[#101828]'
                        : 'font-medium text-[#667085]'
                  }`}
                >
                  {s.label}
                </span>
              </button>

              {idx < STEPS.length - 1 && (
                <div
                  className={`mx-3 h-px flex-1 ${
                    isCompleted ? 'bg-[#15803D]/40' : 'bg-[#E4E7EC]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
