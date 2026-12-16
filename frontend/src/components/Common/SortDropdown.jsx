import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, Check, RotateCcw } from 'lucide-react';

export function SortColumnHeader({
  label,
  field,
  sortBy,
  sortOrder,
  onSort,
  className = '',
}) {
  const isActive = sortBy === field;

  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      style={isActive ? { color: 'var(--accent-primary)' } : undefined}
      className={`inline-flex items-center gap-1 cursor-pointer transition-colors hover:opacity-90 ${className}`}
    >
      <span>{label}</span>
      {isActive ? (
        sortOrder === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        ) : (
          <ArrowDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        )
      ) : (
        <ArrowUpDown className="w-3.5 h-3.5 shrink-0 opacity-60" />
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
  buttonHeightClass = 'min-h-[38px]',
  className = '',
}) {
  const [open, setOpen] = useState(false);
  const [hoveredId, setHoveredId] = useState(null);
  const [placement, setPlacement] = useState({
    vertical: 'bottom',
    horizontal: 'right',
    maxListHeight: 288,
  });

  const containerRef = useRef(null);
  const buttonRef = useRef(null);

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

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;

    const updatePosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelWidth = Math.min(288, vw - 24);
      const spaceBelow = vh - rect.bottom - 16;
      const spaceAbove = rect.top - 16;

      const vertical = spaceBelow < 240 && spaceAbove > spaceBelow ? 'top' : 'bottom';
      const availableVertical = vertical === 'bottom' ? spaceBelow : spaceAbove;
      const maxListHeight = Math.max(160, Math.min(288, availableVertical - 52));

      // Prefer right-aligned to the button unless that would clip off the left edge
      let horizontal = 'right';
      if (rect.right - panelWidth < 12) {
        horizontal = rect.left + panelWidth <= vw - 12 ? 'left' : 'left';
      }

      setPlacement({ vertical, horizontal, maxListHeight });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const isCustomSort = sortBy !== defaultSortBy || sortOrder !== defaultSortOrder;
  const activeOption =
    options.find((opt) => opt.sortBy === sortBy && opt.sortOrder === sortOrder) ||
    options.find((opt) => opt.sortBy === sortBy && opt.singleDirection);

  const handleReset = () => {
    if (!isCustomSort) return;
    if (onReset) onReset();
    else onChange(defaultSortBy, defaultSortOrder);
    setOpen(false);
  };

  const DirectionIcon =
    sortOrder === 'asc' ? ArrowUp : sortOrder === 'desc' ? ArrowDown : ArrowUpDown;

  const isHighlighted = open || isCustomSort;

  const panelPositionStyle = {
    ...(placement.vertical === 'top'
      ? { bottom: 'calc(100% + 6px)' }
      : { top: 'calc(100% + 6px)' }),
    ...(placement.horizontal === 'left' ? { left: 0 } : { right: 0 }),
    width: 'min(18rem, calc(100vw - 1.5rem))',
    backgroundColor: 'var(--bg-card)',
    borderColor: 'var(--border-primary)',
    boxShadow: 'var(--shadow-elevated)',
  };

  return (
    <div
      className={`relative shrink-0 ${className}`}
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={activeOption ? `Sort by: ${activeOption.label}` : 'Sort by'}
        style={{
          backgroundColor: isHighlighted ? 'var(--accent-soft)' : 'var(--bg-card)',
          borderColor: isHighlighted ? 'var(--accent-primary)' : 'var(--border-primary)',
          color: isHighlighted ? 'var(--accent-primary)' : 'var(--text-primary)',
        }}
        className={`${buttonHeightClass} inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium border cursor-pointer transition-colors whitespace-nowrap`}
      >
        {isCustomSort ? (
          <DirectionIcon className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>Sort by</span>
        {activeOption && (
          <span
            className="hidden 2xl:inline text-[12px] font-normal max-w-[130px] truncate"
            style={{ color: isHighlighted ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
          >
            · {activeOption.label}
          </span>
        )}
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={title}
          style={panelPositionStyle}
          className="absolute z-50 border rounded-lg p-2 space-y-1"
        >
          <div
            className="flex items-center justify-between gap-2 px-2 py-1.5 border-b"
            style={{ borderColor: 'var(--border-secondary)' }}
          >
            <span
              className="text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {title}
            </span>
            <button
              type="button"
              onClick={handleReset}
              disabled={!isCustomSort}
              style={{
                color: isCustomSort ? 'var(--accent-primary)' : 'var(--text-muted)',
                opacity: isCustomSort ? 1 : 0.5,
              }}
              className={`inline-flex items-center gap-1 text-[12px] font-medium transition-opacity ${
                isCustomSort ? 'hover:underline cursor-pointer' : 'cursor-not-allowed'
              }`}
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Reset to Default</span>
            </button>
          </div>

          <div
            style={{ maxHeight: `${placement.maxListHeight}px` }}
            className="overflow-y-auto overscroll-contain py-0.5 space-y-0.5 pr-0.5"
          >
            {options.map((opt) => {
              const isSelected = opt.singleDirection
                ? opt.sortBy === sortBy
                : opt.sortBy === sortBy && opt.sortOrder === sortOrder;
              const isHovered = hoveredId === opt.id;
              const isDisabled = Boolean(opt.disabled);

              let bgColor = 'transparent';
              let textColor = 'var(--text-primary)';
              if (isDisabled) {
                textColor = 'var(--text-muted)';
              } else if (isSelected) {
                bgColor = 'var(--accent-soft)';
                textColor = 'var(--accent-primary)';
              } else if (isHovered) {
                bgColor = 'var(--bg-hover)';
                textColor = 'var(--text-primary)';
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={isDisabled}
                  onMouseEnter={() => setHoveredId(opt.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange(opt.sortBy, opt.sortOrder);
                    setOpen(false);
                  }}
                  style={{
                    backgroundColor: bgColor,
                    color: textColor,
                    opacity: isDisabled ? 0.5 : 1,
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-[13px] transition-colors ${
                    isSelected ? 'font-semibold' : 'font-normal'
                  } ${isDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--accent-primary)' }}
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
