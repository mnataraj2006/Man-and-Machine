import React from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Dumbbell,
  Fingerprint,
  Receipt,
  Smartphone,
  UserCheck,
  Users,
} from 'lucide-react';

export default function FeatureShowcase() {
  return (
    <section id="features" className="border-b border-[#E4DDE0] bg-[#F9F7F4] py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Section header */}
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#C51D35]">
            Platform capabilities
          </p>
          <h2 className="mt-3 text-3xl font-bold text-[#19191F] sm:text-4xl">
            Every operational workflow, unified in one workspace.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-[#62626D]">
            Replace scattered spreadsheets, disconnected billing tools, and manual attendance logs
            with structured workflows built for single clubs and multi-branch gym brands.
          </p>
        </div>

        {/* Row 1: Asymmetric Bento — Member & Membership (7 cols) + Biometric Access (5 cols) */}
        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          {/* Card 1: Member & Membership Management */}
          <div className="gl-shadow-card gl-card-interactive flex flex-col justify-between rounded-2xl border border-[#E4DDE0] bg-white p-6 sm:p-8 lg:col-span-7">
            <div>
              <div className="inline-flex items-center gap-2 rounded-lg bg-[#FBECEF] px-3 py-1 text-xs font-semibold text-[#C51D35]">
                <Users className="h-3.5 w-3.5" />
                Members & Subscriptions
              </div>
              <h3 className="mt-4 text-2xl font-bold text-[#19191F]">
                Complete member lifecycle from registration to renewal
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#62626D]">
                Maintain rich member profiles, assign flexible plans, track freezes and renewals,
                and see expiring memberships before revenue slips away.
              </p>
            </div>

            <div className="mt-6 rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4DDE0] pb-3">
                <div>
                  <p className="text-xs font-bold text-[#19191F]">Rohan Sharma • #MEM-1042</p>
                  <p className="text-[11px] text-[#62626D]">Annual Strength + PT • Indiranagar Branch</p>
                </div>
                <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#166534]">
                  Active
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center sm:text-left">
                <div className="rounded-lg bg-white p-2.5 border border-[#E4DDE0]">
                  <p className="text-[10px] uppercase tracking-wide text-[#62626D]">Valid Until</p>
                  <p className="mt-0.5 text-xs font-bold text-[#19191F]">18 Nov 2026</p>
                </div>
                <div className="rounded-lg bg-white p-2.5 border border-[#E4DDE0]">
                  <p className="text-[10px] uppercase tracking-wide text-[#62626D]">Balance</p>
                  <p className="mt-0.5 text-xs font-bold text-[#15803D]">₹0 Settled</p>
                </div>
                <div className="rounded-lg bg-white p-2.5 border border-[#E4DDE0]">
                  <p className="text-[10px] uppercase tracking-wide text-[#62626D]">Trainer</p>
                  <p className="mt-0.5 text-xs font-bold text-[#19191F]">Arjun K.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Biometric Attendance & Access Control (Soft Crimson Blush surface) */}
          <div className="gl-shadow-card gl-card-interactive flex flex-col justify-between rounded-2xl border border-[#F3C5CE] bg-[#FBECEF] p-6 sm:p-8 lg:col-span-5">
            <div>
              <div className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1 text-xs font-semibold text-[#C51D35] border border-[#F3C5CE]">
                <Fingerprint className="h-3.5 w-3.5" />
                ADMS Biometric Access
              </div>
              <h3 className="mt-4 text-2xl font-bold text-[#19191F]">
                Hardware-backed check-in control
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#62626D]">
                Connect compatible eSSL / ZKTeco ADMS-protocol biometric terminals to sync
                member IDs, log live attendance, and enforce active membership status at entry.
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-[#F3C5CE] bg-white px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                  <div>
                    <p className="text-xs font-semibold text-[#19191F]">ADMS Terminal • Main Gate</p>
                    <p className="text-[11px] text-[#62626D]">Active membership verified</p>
                  </div>
                </div>
                <span className="gl-mono text-[11px] font-medium text-[#15803D]">ALLOW</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#F3C5CE] bg-white px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Fingerprint className="h-4 w-4 text-[#C51D35]" />
                  <div>
                    <p className="text-xs font-semibold text-[#19191F]">Expired Plan Guard</p>
                    <p className="text-[11px] text-[#62626D]">Flags unpaid or lapsed profiles</p>
                  </div>
                </div>
                <span className="gl-mono text-[11px] font-medium text-[#C51D35]">BLOCK</span>
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Financial Management (5 cols) + Multi-Branch & Staff (7 cols) */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Card 3: Financial Management */}
          <div className="gl-shadow-card gl-card-interactive flex flex-col justify-between rounded-2xl border border-[#E4DDE0] bg-white p-6 sm:p-8 lg:col-span-5">
            <div>
              <div className="inline-flex items-center gap-2 rounded-lg bg-[#FBECEF] px-3 py-1 text-xs font-semibold text-[#C51D35]">
                <Receipt className="h-3.5 w-3.5" />
                Finance & GST Billing
              </div>
              <h3 className="mt-4 text-2xl font-bold text-[#19191F]">
                Clean ledgers, invoices, and collections
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#62626D]">
                Record cash, UPI, or card payments, issue itemized GST-ready invoices, track
                operational expenses, and monitor outstanding member balances.
              </p>
            </div>

            <div className="mt-6 rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#62626D]">Total Collections (MTD)</span>
                <span className="font-bold text-[#19191F]">₹5,42,000</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E4DDE0]">
                <div className="h-full w-[82%] rounded-full bg-[#C51D35]" />
              </div>
              <div className="flex items-center justify-between pt-1 text-[11px] text-[#62626D]">
                <span>Expenses: ₹1,12,000</span>
                <span className="font-semibold text-[#C51D35]">Dues: ₹18,400</span>
              </div>
            </div>
          </div>

          {/* Card 4: Multi-Branch Operations + Trainer & Member Portals */}
          <div className="gl-shadow-card gl-card-interactive grid gap-6 rounded-2xl border border-[#E4DDE0] bg-white p-6 sm:grid-cols-2 sm:p-8 lg:col-span-7">
            <div className="flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg bg-[#F3EFEB] px-3 py-1 text-xs font-semibold text-[#19191F]">
                  <Building2 className="h-3.5 w-3.5 text-[#C51D35]" />
                  Multi-Branch Control
                </div>
                <h3 className="mt-4 text-xl font-bold text-[#19191F]">
                  Scale across locations without losing oversight
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#62626D]">
                  Keep branch members, invoices, and biometric hardware isolated per location while
                  owners switch or compare performance centrally.
                </p>
              </div>
              <div className="mt-5 space-y-2">
                {['Indiranagar Flagship', 'Koramangala Studio', 'HSR Layout'].map((b, i) => (
                  <div
                    key={b}
                    className="flex items-center justify-between rounded-lg border border-[#E4DDE0] bg-[#F9F7F4] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[#19191F]">{b}</span>
                    <span className="text-[11px] text-[#62626D]">{i === 0 ? 'Primary' : 'Scoped'}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between border-t border-[#E4DDE0] pt-6 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg bg-[#F3EFEB] px-3 py-1 text-xs font-semibold text-[#19191F]">
                  <Dumbbell className="h-3.5 w-3.5 text-[#C51D35]" />
                  Trainer & Member Portals
                </div>
                <h3 className="mt-4 text-xl font-bold text-[#19191F]">
                  Dedicated experiences for staff and members
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#62626D]">
                  Trainers manage assigned clients and attendance; members view their active plan,
                  invoices, and progress from any mobile browser.
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <UserCheck className="h-4 w-4 text-[#C51D35]" />
                  <p className="mt-2 text-xs font-bold text-[#19191F]">Trainer Portal</p>
                  <p className="mt-0.5 text-[11px] text-[#62626D]">Assigned clients & logs</p>
                </div>
                <div className="rounded-xl border border-[#E4DDE0] bg-[#F9F7F4] p-3">
                  <Smartphone className="h-4 w-4 text-[#C51D35]" />
                  <p className="mt-2 text-xs font-bold text-[#19191F]">Member Portal</p>
                  <p className="mt-0.5 text-[11px] text-[#62626D]">Plans, bills & check-ins</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
