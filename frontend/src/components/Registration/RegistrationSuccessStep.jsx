import React from 'react';
import { ArrowRight, CheckCircle2, FileText } from 'lucide-react';

export default function RegistrationSuccessStep({
  activationResult,
  activePlan,
  branchName,
  onGoToDashboard,
  onGoToSetup,
}) {
  const gymName = activationResult?.tenant?.name || 'Your gym';
  const planName = activationResult?.subscription?.planId?.name || activePlan?.name || 'Active plan';
  const subStatus = activationResult?.subscription?.status || 'ACTIVE';
  const ownerEmail = activationResult?.user?.email || '';
  const invoiceNumber = activationResult?.invoice?.invoiceNumber || '';

  return (
    <div className="mx-auto max-w-2xl rounded-lg border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#ECFDF3] text-[#15803D]">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-[26px] font-semibold text-[#101828]">Welcome to GymOS</h1>
          <p className="text-[14px] text-[#475467]">Your gym workspace is ready.</p>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-b border-[#E4E7EC] py-5 text-[13px]">
        <div>
          <dt className="text-[#667085]">Gym name</dt>
          <dd className="mt-0.5 font-semibold text-[#101828]">{gymName}</dd>
        </div>
        <div>
          <dt className="text-[#667085]">Active subscription plan</dt>
          <dd className="mt-0.5 font-semibold text-[#101828]">{planName} ({subStatus})</dd>
        </div>
        <div>
          <dt className="text-[#667085]">First branch</dt>
          <dd className="mt-0.5 font-medium text-[#101828]">{branchName || 'Main Branch'}</dd>
        </div>
        <div>
          <dt className="text-[#667085]">Owner account email</dt>
          <dd className="mt-0.5 font-medium text-[#101828]">{ownerEmail}</dd>
        </div>
        {activationResult?.registrationRef && (
          <div>
            <dt className="text-[#667085]">Registration reference</dt>
            <dd className="mt-0.5 font-medium text-[#101828]">{activationResult.registrationRef}</dd>
          </div>
        )}
        {invoiceNumber && (
          <div>
            <dt className="text-[#667085]">SaaS invoice</dt>
            <dd className="mt-0.5 font-medium text-[#101828] inline-flex items-center gap-1">
              <FileText className="h-3.5 w-3.5 text-[#667085]" /> {invoiceNumber}
            </dd>
          </div>
        )}
      </dl>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onGoToDashboard}
          style={{ backgroundColor: '#D92D20', color: '#FFFFFF' }}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D92D20] px-5 h-11 text-[14px] font-medium !text-white hover:bg-[#B42318] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92D20]"
        >
          <span>Go to dashboard</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onGoToSetup}
          className="inline-flex items-center justify-center rounded-md border border-[#D0D5DD] bg-white px-5 h-11 text-[14px] font-medium text-[#344054] hover:bg-[#F8F9FB]"
        >
          Complete gym setup
        </button>
      </div>
    </div>
  );
}
