import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Plus, Check, Search } from 'lucide-react';

/**
 * Accessible searchable dropdown that supports selecting from tenant-specific options
 * or creating a new value inline when permitted.
 */
export default function SearchableCreatableSelect({
  id,
  label,
  required = false,
  value = '',
  options = [],
  placeholder = 'Select or type...',
  allowCreate = true,
  disabled = false,
  error = '',
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const normalizedOptions = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const opt of options) {
      const clean = String(opt || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }
    return list;
  }, [options]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter((opt) => opt.toLowerCase().includes(q));
  }, [normalizedOptions, query]);

  const trimmedQuery = query.trim();
  const exactMatchExists = normalizedOptions.some(
    (opt) => opt.toLowerCase() === trimmedQuery.toLowerCase()
  );
  const canCreate = allowCreate && trimmedQuery.length > 0 && !exactMatchExists;

  const handleSelect = (val) => {
    onChange?.(val);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-[#C2C5CC] mb-1.5"
        >
          {label}
          {required && <span className="text-[#F24B3D] ml-0.5">*</span>}
        </label>
      )}

      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
          setTimeout(() => inputRef.current?.focus(), 20);
        }}
        className={`w-full min-h-[40px] px-3 py-2 rounded-[6px] bg-[#111114] border text-left text-sm flex items-center justify-between gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 disabled:opacity-50 ${
          error
            ? 'border-red-500/70 text-[#F5F5F7]'
            : open
              ? 'border-[#F24B3D] text-[#F5F5F7]'
              : 'border-[#2A2A32] hover:border-[#3A3A46] text-[#F5F5F7]'
        }`}
      >
        <span className={value ? 'text-[#F5F5F7] truncate' : 'text-[#9CA0A8] truncate'}>
          {value || placeholder}
        </span>
        <ChevronDown className={`w-4 h-4 text-[#9CA0A8] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute z-40 mt-1.5 w-full rounded-[6px] bg-[#16161A] border border-[#2A2A32] shadow-xl overflow-hidden"
        >
          <div className="p-2 border-b border-[#26262E] flex items-center gap-2 bg-[#111114]">
            <Search className="w-3.5 h-3.5 text-[#9CA0A8] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtered.length > 0 && trimmedQuery) {
                    handleSelect(filtered[0]);
                  } else if (canCreate) {
                    handleSelect(trimmedQuery);
                  }
                } else if (e.key === 'Escape') {
                  setOpen(false);
                }
              }}
              placeholder={allowCreate ? 'Search or type new...' : 'Search...'}
              className="w-full bg-transparent text-xs text-[#F5F5F7] placeholder:text-[#9CA0A8] focus:outline-none"
            />
          </div>

          <div className="max-h-48 overflow-y-auto py-1">
            {filtered.map((opt) => {
              const selected = opt.toLowerCase() === String(value || '').trim().toLowerCase();
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => handleSelect(opt)}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                    selected
                      ? 'bg-[#D62E1F]/15 text-[#F5F5F7] font-medium'
                      : 'text-[#C2C5CC] hover:bg-[#1E1E24] hover:text-[#F5F5F7]'
                  }`}
                >
                  <span className="truncate">{opt}</span>
                  {selected && <Check className="w-3.5 h-3.5 text-[#F24B3D] shrink-0" />}
                </button>
              );
            })}

            {canCreate && (
              <button
                type="button"
                onClick={() => handleSelect(trimmedQuery)}
                className="w-full px-3 py-2 text-left text-xs flex items-center gap-2 text-[#F24B3D] hover:bg-[#1E1E24] border-t border-[#26262E] font-medium"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Create &ldquo;{trimmedQuery}&rdquo;</span>
              </button>
            )}

            {filtered.length === 0 && !canCreate && (
              <div className="px-3 py-3 text-xs text-[#9CA0A8] text-center">
                No matching options
              </div>
            )}
          </div>
        </div>
      )}

      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
