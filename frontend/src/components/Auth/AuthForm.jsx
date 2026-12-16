import React from 'react';

export default function AuthForm({ onSubmit, children, className = '' }) {
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className={`flex flex-col gap-4 w-full ${className}`}
    >
      {children}
    </form>
  );
}
