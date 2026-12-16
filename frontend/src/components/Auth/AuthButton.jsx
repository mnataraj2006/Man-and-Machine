import React from 'react';
import { Loader2 } from 'lucide-react';

export default function AuthButton({
  children,
  variant = 'primary', // 'primary' | 'secondary'
  loading = false,
  loadingText = '',
  disabled = false,
  className = '',
  type = 'button',
  ...props
}) {
  const isPrimary = variant === 'primary';

  const baseStyle = isPrimary
    ? {
        backgroundColor: '#D62E1F',
        color: '#FFFFFF',
        borderColor: '#D62E1F',
      }
    : {
        backgroundColor: '#FFFFFF',
        color: '#0F172A',
        borderColor: '#E2E8F0',
      };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      style={baseStyle}
      className={`w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg border px-5 py-2.5 text-[14px] font-semibold transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
        isPrimary ? 'hover:brightness-95' : 'hover:bg-[#F8FAFC]'
      } ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {loading && loadingText ? <span>{loadingText}</span> : children}
    </button>
  );
}
