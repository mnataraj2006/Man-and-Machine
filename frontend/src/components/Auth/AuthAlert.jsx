import React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

const TONE_STYLES = {
  error: {
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#991B1B',
    iconColor: '#DC2626',
    Icon: AlertCircle,
    role: 'alert',
  },
  warning: {
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#92400E',
    iconColor: '#D97706',
    Icon: AlertTriangle,
    role: 'alert',
  },
  success: {
    bg: '#ECFDF5',
    border: '#A7F3D0',
    text: '#065F46',
    iconColor: '#059669',
    Icon: CheckCircle2,
    role: 'status',
  },
  info: {
    bg: '#F8FAFC',
    border: '#CBD5E1',
    text: '#0F172A',
    iconColor: '#0F2942',
    Icon: Info,
    role: 'status',
  },
};

export default function AuthAlert({ tone = 'error', message, children, className = '' }) {
  if (!message && !children) return null;
  const cfg = TONE_STYLES[tone] || TONE_STYLES.error;
  const Icon = cfg.Icon;

  return (
    <div
      role={cfg.role}
      style={{
        backgroundColor: cfg.bg,
        borderColor: cfg.border,
        color: cfg.text,
      }}
      className={`rounded-lg border px-3.5 py-3 text-[13px] flex items-start gap-2.5 ${className}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color: cfg.iconColor }} aria-hidden="true" />
      <div className="leading-relaxed">{message || children}</div>
    </div>
  );
}
