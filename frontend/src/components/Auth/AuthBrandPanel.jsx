import React from 'react';
import { CreditCard, Fingerprint, Layers } from 'lucide-react';
import BrandLogo from '../Brand/BrandLogo.jsx';

const FEATURE_HIGHLIGHTS = [
  {
    icon: CreditCard,
    title: 'Membership & Billing',
    desc: 'Plans, renewals, invoices, and automated reminders.',
  },
  {
    icon: Fingerprint,
    title: 'Smart Biometric Access',
    desc: 'Real-time door access and attendance synchronization.',
  },
  {
    icon: Layers,
    title: 'Connected Gym Operations',
    desc: 'Members, staff, trainers, and branches in one place.',
  },
];

export default function AuthBrandPanel({ tenantBrand = null }) {
  return (
    <section
      aria-label="GymOS platform overview"
      style={{ backgroundColor: '#0F2942', color: '#FFFFFF' }}
      className="hidden lg:flex lg:w-[42%] xl:w-[43%] relative overflow-hidden p-10 xl:p-14 flex-col justify-between shrink-0"
    >
      {/* Subtle geometric grid accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, #FFFFFF 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }}
      />

      <div className="relative z-10">
        <BrandLogo
          variant="horizontal"
          theme="dark"
          size="lg"
          tenantBrand={tenantBrand}
          subtitle=""
        />
      </div>

      <div className="relative z-10 my-auto py-10 space-y-6 max-w-md">
        <h1
          className="text-3xl xl:text-[36px] font-bold tracking-tight leading-[1.16]"
          style={{ color: '#FFFFFF', fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
        >
          Your gym.
          <br />
          One platform.
          <br />
          <span style={{ color: '#D62E1F' }}>More possibilities.</span>
        </h1>

        <p
          className="text-[15px] leading-relaxed"
          style={{ color: '#CBD5E1' }}
        >
          Manage your members, team, payments and gym operations in one place.
        </p>

        <ul className="pt-4 space-y-4 border-t" style={{ borderColor: 'rgba(255,255,255,0.12)' }}>
          {FEATURE_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title} className="flex items-start gap-3">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: '#F8FAFC',
                  }}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-[14px] font-semibold" style={{ color: '#FFFFFF' }}>
                    {item.title}
                  </div>
                  <div className="text-[13px]" style={{ color: '#94A3B8' }}>
                    {item.desc}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div
        className="relative z-10 text-[12px]"
        style={{ color: '#94A3B8' }}
      >
        {tenantBrand?.name ? `${tenantBrand.name} · Powered by GymOS` : 'GymOS Platform'}
      </div>
    </section>
  );
}
