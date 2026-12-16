import React from 'react';
import { Loader2 } from 'lucide-react';

export default function AuthLoadingState({ message = 'Verifying your link...' }) {
  return (
    <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
      <Loader2 className="w-7 h-7 animate-spin" style={{ color: '#D62E1F' }} aria-hidden="true" />
      <p className="text-[14px] font-medium" style={{ color: '#64748B' }}>
        {message}
      </p>
    </div>
  );
}
