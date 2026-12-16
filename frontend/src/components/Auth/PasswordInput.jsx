import React, { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import AuthInput from './AuthInput.jsx';

export default function PasswordInput({
  id = 'password',
  label = 'Password',
  showToggle = true,
  ...props
}) {
  const [visible, setVisible] = useState(false);

  return (
    <AuthInput
      id={id}
      label={label}
      type={visible ? 'text' : 'password'}
      icon={Lock}
      rightSlot={
        showToggle ? (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            className="absolute inset-y-0 right-0 pr-3.5 flex items-center transition-colors cursor-pointer hover:opacity-80"
            style={{ color: '#64748B' }}
          >
            {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        ) : null
      }
      {...props}
    />
  );
}
