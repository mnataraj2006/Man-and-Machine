import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  CreditCard,
  LayoutDashboard,
  ScanFace,
  Users,
} from 'lucide-react';

const TABS = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'members', label: 'Members', Icon: Users },
  { id: 'finance', label: 'Finance', Icon: CreditCard },
  { id: 'biometrics', label: 'Biometrics', Icon: ScanFace },
  { id: 'branches', label: 'Branches', Icon: Building2 },
];

const REVENUE_SERIES = [
  { month: 'Jul', value: 495000, pct: 58 },
  { month: 'Aug', value: 538000, pct: 66 },
  { month: 'Sep', value: 522000, pct: 62 },
  { month: 'Oct', value: 589000, pct: 76 },
  { month: 'Nov', value: 642000, pct: 86 },
  { month: 'Dec', value: 684500, pct: 96 },
];

const DEMO_MEMBERS = [
  { name: 'Arjun Mehta', plan: 'Annual Strength', branch: 'Anna Nagar', renewal: '14 Feb 2027', visits: '22 / mo', status: 'Active' },
  { name: 'Priya Nair', plan: 'Quarterly PT', branch: 'Velachery', renewal: '19 Dec 2026', visits: '18 / mo', status: 'Renewing' },
  { name: 'Vikram Rao', plan: 'Monthly Pro', branch: 'Anna Nagar', renewal: '28 Dec 2026', visits: '15 / mo', status: 'Active' },
  { name: 'Sneha Iyer', plan: 'Annual All-Access', branch: 'Porur', renewal: '09 Mar 2027', visits: '24 / mo', status: 'Active' },
  { name: 'Karthik S.', plan: 'Half-Yearly Fit', branch: 'Velachery', renewal: '04 Dec 2026', visits: '04 / mo', status: 'Expired' },
];

const DEMO_INVOICES = [
  { id: 'INV-0842', member: 'Arjun Mehta', item: 'Annual Strength Renewal', amount: '₹18,500', method: 'UPI', status: 'Paid' },
  { id: 'INV-0841', member: 'Priya Nair', item: 'Quarterly Personal Training', amount: '₹12,000', method: 'Card', status: 'Paid' },
  { id: 'INV-0840', member: 'Rohan Kapoor', item: 'Monthly Pro Plan', amount: '₹2,800', method: 'Cash', status: 'Paid' },
  { id: 'INV-0839', member: 'Karthik S.', item: 'Half-Yearly Fit Renewal', amount: '₹8,500', method: 'Pending', status: 'Due' },
];

const DEMO_BIOMETRICS = [
  { time: '07:42 AM', member: 'Arjun Mehta', device: 'Main Entrance Terminal', direction: 'Check-in', eligibility: 'Eligible' },
  { time: '07:39 AM', member: 'Priya Nair', device: 'Velachery Turnstile', direction: 'Check-in', eligibility: 'Eligible' },
  { time: '07:35 AM', member: 'Karthik S.', device: 'Velachery Turnstile', direction: 'Denied', eligibility: 'Expired' },
  { time: '07:31 AM', member: 'Sneha Iyer', device: 'Porur Lobby Terminal', direction: 'Check-in', eligibility: 'Eligible' },
];

const DEMO_BRANCHES = [
  { name: 'Anna Nagar', members: 542, revenue: '₹3,12,000', attendance: '148 today', staff: '8 Trainers · 4 Staff' },
  { name: 'Velachery', members: 418, revenue: '₹2,24,500', attendance: '104 today', staff: '6 Trainers · 3 Staff' },
  { name: 'Porur', members: 288, revenue: '₹1,48,000', attendance: '60 today', staff: '4 Trainers · 2 Staff' },
];

export default function InteractiveProductExperience() {
  const [activeTab, setActiveTab] = useState('overview');
  const [chartVisible, setChartVisible] = useState(false);
  const sectionRef = useRef(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setChartVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setChartVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleKeyDown = (e, idx) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
    }
  };

  return (
    <section id="features" ref={sectionRef} className="gl-section gl-grid-bg bg-[#FFFFFF]">
      <div className="gl-container flex flex-col gap-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-xl space-y-2">
            <p className="gl-kicker">Interactive preview</p>
            <h2 className="gl-h2 text-[#19191D]">See your gym in action.</h2>
            <p className="gl-lead text-[#71717A]">
              Explore how GymOS brings your daily operations together.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="GymOS product views"
            className="flex flex-wrap gap-1 rounded-[8px] border border-[#E4E4E7] bg-[#F4F3EF] p-1"
          >
            {TABS.map(({ id, label, Icon }, idx) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  id={`demo-tab-${id}`}
                  aria-selected={selected}
                  aria-controls={`demo-panel-${id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(id)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                  className={`inline-flex items-center gap-1.5 rounded-[6px] px-3.5 py-2 text-[13px] font-medium transition-all duration-150 cursor-pointer ${
                    selected
                      ? 'bg-[#FFFFFF] text-[#19191D] shadow-sm'
                      : 'text-[#71717A] hover:text-[#19191D]'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${selected ? 'text-[#C51D35]' : ''}`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Stable-height Product Frame */}
        <div className="gl-device-shadow overflow-hidden rounded-[8px] border border-[#E4E4E7] bg-[#FFFFFF]">
          {/* Browser Chrome */}
          <div className="flex items-center justify-between border-b border-[#E4E4E7] bg-[#F4F3EF] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#D4D4D8]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D4D4D8]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D4D4D8]" />
              </div>
              <span className="ml-2 text-[12px] font-medium text-[#19191D]">
                GymOS Workspace — {TABS.find((t) => t.id === activeTab)?.label}
              </span>
            </div>
            <span className="rounded-[4px] border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#71717A]">
              Demonstration data
            </span>
          </div>

          {/* Panel Body */}
          <div
            role="tabpanel"
            id={`demo-panel-${activeTab}`}
            aria-labelledby={`demo-tab-${activeTab}`}
            className="min-h-[430px] p-5 sm:p-7"
          >
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  {[
                    ['Active Members', '1,104', '+48 this month'],
                    ['Daily Attendance', '312', '89% biometric'],
                    ['Monthly Revenue', '₹6,84,500', '+14.2% vs last mo'],
                    ['Upcoming Renewals', '38', 'Next 7 days'],
                  ].map(([title, val, sub]) => (
                    <div key={title} className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-4">
                      <p className="text-[12px] font-medium text-[#71717A]">{title}</p>
                      <p className="mt-1.5 text-[24px] font-semibold tracking-tight text-[#19191D] tabular-nums">
                        {val}
                      </p>
                      <p className="mt-1 text-[11px] text-[#71717A]">{sub}</p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-5 lg:col-span-7">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-[14px] font-semibold text-[#19191D]">Revenue Trend</h3>
                        <p className="text-[12px] text-[#71717A]">6-month membership &amp; PT collections</p>
                      </div>
                      <span className="text-[13px] font-semibold text-[#15803D] tabular-nums">
                        ₹6,84,500
                      </span>
                    </div>
                    <div className="mt-6 flex h-44 items-end gap-3">
                      {REVENUE_SERIES.map((bar, idx) => (
                        <div key={bar.month} className="flex flex-1 flex-col items-center gap-2">
                          <div className="flex h-36 w-full items-end">
                            <div
                              className={`w-full rounded-[4px] transition-all duration-500 ${
                                idx === REVENUE_SERIES.length - 1
                                  ? 'bg-[#C51D35]'
                                  : 'bg-[#19191D]/15'
                              }`}
                              style={{ height: chartVisible ? `${bar.pct}%` : '8%' }}
                            />
                          </div>
                          <span className="text-[11px] font-medium text-[#71717A]">{bar.month}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-5 lg:col-span-5">
                    <h3 className="text-[14px] font-semibold text-[#19191D]">Recent Activity</h3>
                    <div className="mt-4 divide-y divide-[#F4F3EF]">
                      {[
                        ['Arjun Mehta checked in', 'Main Entrance · 07:42 AM'],
                        ['Invoice INV-0842 paid', '₹18,500 via UPI'],
                        ['Priya Nair renewed plan', 'Quarterly Personal Training'],
                        ['Velachery terminal synced', '164 events processed'],
                      ].map(([title, meta]) => (
                        <div key={title} className="flex items-start gap-2.5 py-2.5">
                          <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C51D35]" />
                          <div>
                            <p className="text-[13px] font-medium text-[#19191D]">{title}</p>
                            <p className="text-[11px] text-[#71717A]">{meta}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'members' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-[#71717A]">
                    Showing active, renewing, and recently expired member profiles
                  </p>
                  <span className="text-[12px] font-medium text-[#19191D] tabular-nums">
                    1,248 total records
                  </span>
                </div>
                <div className="overflow-x-auto rounded-[6px] border border-[#E4E4E7]">
                  <table className="w-full min-w-[640px] text-left text-[13px]">
                    <thead className="border-b border-[#E4E4E7] bg-[#F4F3EF] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                      <tr>
                        <th className="px-4 py-3">Member</th>
                        <th className="px-4 py-3">Membership Plan</th>
                        <th className="px-4 py-3">Branch</th>
                        <th className="px-4 py-3">Renewal</th>
                        <th className="px-4 py-3">Attendance</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {DEMO_MEMBERS.map((m) => (
                        <tr key={m.name} className="hover:bg-[#F4F3EF]/50">
                          <td className="px-4 py-3 font-medium text-[#19191D]">{m.name}</td>
                          <td className="px-4 py-3 text-[#19191D]">{m.plan}</td>
                          <td className="px-4 py-3 text-[#71717A]">{m.branch}</td>
                          <td className="px-4 py-3 tabular-nums text-[#19191D]">{m.renewal}</td>
                          <td className="px-4 py-3 tabular-nums text-[#71717A]">{m.visits}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                                m.status === 'Active'
                                  ? 'bg-[#DCFCE7] text-[#14532D]'
                                  : m.status === 'Renewing'
                                    ? 'bg-[#FEF3C7] text-[#92400E]'
                                    : 'bg-[#FEE2E2] text-[#991B1B]'
                              }`}
                            >
                              {m.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'finance' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {[
                    ['Collected This Month', '₹6,84,500', 'UPI 54% · Card 28% · Cash 18%'],
                    ['Collected Today', '₹42,800', '14 verified invoices'],
                    ['Outstanding Payments', '₹24,500', '4 pending renewals'],
                  ].map(([label, val, note]) => (
                    <div key={label} className="rounded-[6px] border border-[#E4E4E7] bg-[#F4F3EF]/50 p-4">
                      <p className="text-[12px] font-medium text-[#71717A]">{label}</p>
                      <p className="mt-1 text-[22px] font-semibold text-[#19191D] tabular-nums">{val}</p>
                      <p className="mt-1 text-[11px] text-[#71717A]">{note}</p>
                    </div>
                  ))}
                </div>
                <div className="overflow-x-auto rounded-[6px] border border-[#E4E4E7]">
                  <table className="w-full min-w-[600px] text-left text-[13px]">
                    <thead className="border-b border-[#E4E4E7] bg-[#F4F3EF] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                      <tr>
                        <th className="px-4 py-3">Invoice</th>
                        <th className="px-4 py-3">Member</th>
                        <th className="px-4 py-3">Description</th>
                        <th className="px-4 py-3">Amount</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {DEMO_INVOICES.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-3 font-medium tabular-nums text-[#19191D]">{inv.id}</td>
                          <td className="px-4 py-3 text-[#19191D]">{inv.member}</td>
                          <td className="px-4 py-3 text-[#71717A]">{inv.item}</td>
                          <td className="px-4 py-3 font-semibold tabular-nums text-[#19191D]">{inv.amount}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                                inv.status === 'Paid'
                                  ? 'bg-[#DCFCE7] text-[#14532D]'
                                  : 'bg-[#FEF3C7] text-[#92400E]'
                              }`}
                            >
                              {inv.status} · {inv.method}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'biometrics' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {[
                    ['Main Entrance Terminal', 'Anna Nagar · Online', '148 check-ins today'],
                    ['Velachery Turnstile', 'Velachery · Online', '104 check-ins today'],
                    ['Porur Lobby Terminal', 'Porur · Online', '60 check-ins today'],
                  ].map(([name, meta, count]) => (
                    <div key={name} className="rounded-[6px] border border-[#E4E4E7] p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold text-[#19191D]">{name}</span>
                        <span className="h-2 w-2 rounded-full bg-[#15803D]" aria-label="Online" />
                      </div>
                      <p className="mt-1 text-[12px] text-[#71717A]">{meta}</p>
                      <p className="mt-2 text-[12px] font-medium text-[#15803D] tabular-nums">{count}</p>
                    </div>
                  ))}
                </div>
                <div className="overflow-x-auto rounded-[6px] border border-[#E4E4E7]">
                  <table className="w-full min-w-[600px] text-left text-[13px]">
                    <thead className="border-b border-[#E4E4E7] bg-[#F4F3EF] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                      <tr>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3">Member</th>
                        <th className="px-4 py-3">Terminal</th>
                        <th className="px-4 py-3">Event</th>
                        <th className="px-4 py-3">Eligibility</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {DEMO_BIOMETRICS.map((b) => (
                        <tr key={`${b.time}-${b.member}`}>
                          <td className="px-4 py-3 tabular-nums text-[#71717A]">{b.time}</td>
                          <td className="px-4 py-3 font-medium text-[#19191D]">{b.member}</td>
                          <td className="px-4 py-3 text-[#71717A]">{b.device}</td>
                          <td className="px-4 py-3 text-[#19191D]">{b.direction}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                                b.eligibility === 'Eligible'
                                  ? 'bg-[#DCFCE7] text-[#14532D]'
                                  : 'bg-[#FEE2E2] text-[#991B1B]'
                              }`}
                            >
                              {b.eligibility === 'Eligible' && <CheckCircle2 className="h-3 w-3" />}
                              {b.eligibility}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'branches' && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {DEMO_BRANCHES.map((br) => (
                  <div key={br.name} className="rounded-[6px] border border-[#E4E4E7] bg-[#FFFFFF] p-5">
                    <div className="flex items-center justify-between border-b border-[#F4F3EF] pb-3">
                      <h3 className="text-[15px] font-semibold text-[#19191D]">{br.name}</h3>
                      <span className="rounded-[4px] bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#14532D]">
                        Active
                      </span>
                    </div>
                    <div className="mt-4 space-y-3 text-[13px]">
                      <div>
                        <p className="text-[11px] text-[#71717A]">Monthly Revenue</p>
                        <p className="text-[20px] font-semibold text-[#19191D] tabular-nums">
                          {br.revenue}
                        </p>
                      </div>
                      <div className="flex justify-between border-t border-[#F4F3EF] pt-3">
                        <span className="text-[#71717A]">Members</span>
                        <span className="font-medium text-[#19191D] tabular-nums">{br.members}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#71717A]">Attendance</span>
                        <span className="font-medium text-[#19191D] tabular-nums">{br.attendance}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#71717A]">Team</span>
                        <span className="font-medium text-[#19191D]">{br.staff}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
