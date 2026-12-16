import React, { useState, useEffect, useRef } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, Check, RotateCcw } from 'lucide-react';

export function SortColumnHeader({
  label,
  field,
  sortBy,
  sortOrder,
  onSort,
  theme = 'light',
  className = '',
}) {
  const isActive = sortBy === field;
  const activeColor = theme === 'dark' ? 'text-[#F24B3D]' : 'text-[#D62E1F]';
  const hoverColor = theme === 'dark' ? 'hover:text-white' : 'hover:text-slate-900';
  const idleIconColor = theme === 'dark' ? 'text-[#6E737D]' : 'text-slate-400';

  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`inline-flex items-center gap-1 cursor-pointer transition-colors ${hoverColor} ${
        isActive ? activeColor : ''
      } ${className}`}
    >
      <span>{label}</span>
      {isActive ? (
        sortOrder === 'asc' ? (
          <ArrowUp className={`w-3.5 h-3.5 shrink-0 ${activeColor}`} />
        ) : (
          <ArrowDown className={`w-3.5 h-3.5 shrink-0 ${activeColor}`} />
        )
      ) : (
        <ArrowUpDown className={`w-3.5 h-3.5 shrink-0 ${idleIconColor}`} />
      )}
    </button>
  );
}

export default function SortDropdown({
  options = [],
  sortBy,
  sortOrder,
  defaultSortBy = 'createdAt',
  defaultSortOrder = 'desc',
  onChange,
  onReset,
  title = 'Sort by',
  theme = 'light',
  className = '',
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const close = () => setOpen(false);
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const isCustomSort = sortBy !== defaultSortBy || sortOrder !== defaultSortOrder;
  const activeOption =
    options.find((opt) => opt.sortBy === sortBy && opt.sortOrder === sortOrder) ||
    options.find((opt) => opt.sortBy === sortBy && opt.singleDirection);

  const isDark = theme === 'dark';

  const buttonClasses = isDark
    ? open || isCustomSort
      ? 'bg-[#D62E1F]/15 border-[#F24B3D]/50 text-[#F24B3D]'
      : 'bg-[#16161A] border-[#2A2A32] text-[#E5E7EB] hover:border-[#3A3A44] hover:text-white'
    : open || isCustomSort
      ? 'bg-red-50/60 border-[#D62E1F]/40 text-[#D62E1F]'
      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50';

  const panelClasses = isDark
    ? 'bg-[#16161A] border-[#2A2A32] shadow-2xl'
    : 'bg-white border-slate-200 shadow-lg';

  const headerBorderClasses = isDark ? 'border-[#25252D]' : 'border-slate-100';
  const titleClasses = isDark ? 'text-white' : 'text-slate-900';
  const subLabelClasses = isDark ? 'text-[#9CA0A8]' : 'text-slate-600';

  const handleReset = () => {
    if (onReset) onReset();
    else onChange(defaultSortBy, defaultSortOrder);
    setOpen(false);
  };

  const DirectionIcon =
    sortOrder === 'asc' ? ArrowUp : sortOrder === 'desc' ? ArrowDown : ArrowUpDown;

  return (
    <div
      className={`relative ${className}`}
      ref={menuRef}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={activeOption ? `Sort by: ${activeOption.label}` : 'Sort by'}
        className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium border cursor-pointer transition-colors ${buttonClasses}`}
      >
        {isCustomSort ? (
          <DirectionIcon className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>Sort by</span>
        {activeOption && (
          <span
            className={`hidden md:inline text-[12px] font-normal max-w-[155px] truncate ${subLabelClasses}`}
          >
            · {activeOption.label}
          </span>
        )}
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={title}
          className={`absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 w-72 max-w-[calc(100vw-2rem)] border rounded-lg p-2 space-y-1 ${panelClasses}`}
        >
          <div className={`flex items-center justify-between px-2 py-1.5 border-b ${headerBorderClasses}`}>
            <span className={`text-[13px] font-semibold ${titleClasses}`}>{title}</span>
            <button
              type="button"
              onClick={handleReset}
              disabled={!isCustomSort}
              className={`inline-flex items-center gap-1 text-[12px] font-medium hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-default ${
                isDark ? 'text-[#F24B3D]' : 'text-[#D62E1F]'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              Reset to Default
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto py-0.5 space-y-0.5">
            {options.map((opt) => {
              const isSelected = opt.singleDirection
                ? opt.sortBy === sortBy
                : opt.sortBy === sortBy && opt.sortOrder === sortOrder;
              const optionClasses = isSelected
                ? isDark
                  ? 'bg-[#D62E1F]/15 text-[#F24B3D] font-semibold'
                  : 'bg-red-50 text-[#D62E1F] font-semibold'
                : isDark
                  ? 'text-[#D1D5DB] hover:bg-[#1E1E24]'
                  : 'text-slate-700 hover:bg-slate-50';

              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.sortBy, opt.sortOrder);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-[13px] transition-colors cursor-pointer ${optionClasses}`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check
                      className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-[#F24B3D]' : 'text-[#D62E1F]'}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
