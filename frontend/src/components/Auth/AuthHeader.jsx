import React from 'react';
import { ArrowLeft } from 'lucide-react';

export default function AuthHeader({
  title,
  subtitle = '',
  backLabel = 'Back to Website',
  backHref = '/',
  onBack = null,
}) {
  return (
    <div className="space-y-4">
      {backLabel && (
        <a
          href={backHref}
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors hover:opacity-80"
          style={{ color: '#64748B' }}
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{backLabel}</span>
        </a>
      )}

      <div className="space-y-1.5">
        <h2
          className="text-[26px] sm:text-[28px] font-bold tracking-tight leading-tight"
          style={{ color: '#0F172A' }}
        >
          {title}
        </h2>
        {subtitle && (
          <p className="text-[14px] leading-relaxed" style={{ color: '#64748B' }}>
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
