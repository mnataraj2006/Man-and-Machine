import React from 'react';

export default function AuthInput({
  id,
  label,
  error = null,
  icon: Icon = null,
  rightSlot = null,
  labelRight = null,
  className = '',
  inputClassName = '',
  ...props
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {(label || labelRight) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label
              htmlFor={id}
              className="text-[13px] font-medium"
              style={{ color: '#0F172A' }}
            >
              {label}
            </label>
          )}
          {labelRight}
        </div>
      )}

      <div className="relative">
        {Icon && (
          <div
            className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none"
            style={{ color: '#64748B' }}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>
        )}
        <input
          id={id}
          style={{
            backgroundColor: '#FFFFFF',
            color: '#0F172A',
            borderColor: error ? '#DC2626' : '#E2E8F0',
            WebkitBoxShadow: '0 0 0 1000px #FFFFFF inset',
            WebkitTextFillColor: '#0F172A',
          }}
          className={`w-full min-h-[48px] rounded-lg border text-[14px] transition-colors focus:outline-none focus:ring-2 ${
            error
              ? 'focus:border-[#DC2626] focus:ring-red-500/20'
              : 'focus:border-[#0F2942] focus:ring-[#0F2942]/15'
          } ${Icon ? 'pl-10' : 'pl-3.5'} ${rightSlot ? 'pr-11' : 'pr-3.5'} placeholder:text-[#94A3B8] ${inputClassName}`}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          {...props}
        />
        {rightSlot}
      </div>

      {error && (
        <span
          id={`${id}-error`}
          className="text-[12px] font-medium"
          style={{ color: '#DC2626' }}
        >
          {error}
        </span>
      )}
    </div>
  );
}
