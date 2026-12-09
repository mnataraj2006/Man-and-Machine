import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import ReactDOM from 'react-dom';

/**
 * Portal-based action dropdown menu that renders outside clipping containers
 * (overflow-hidden / overflow-x-auto / table wrappers), automatically flips
 * upward when space below is limited, clamps within viewport bounds,
 * repositions on scroll/resize, and supports full keyboard navigation.
 */
export default function PortalActionMenu({
  open,
  onOpenChange,
  trigger,
  children,
  menuWidth = 224,
  align = 'right',
  ariaLabel = 'Actions menu',
}) {
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [coords, setCoords] = useState({ top: -9999, left: -9999, ready: false, placement: 'bottom' });

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl) return;

    const rect = triggerEl.getBoundingClientRect();
    const menuRect = menuEl.getBoundingClientRect();
    const mWidth = menuRect.width || menuWidth;
    const mHeight = menuRect.height || 240;
    const margin = 8;
    const gap = 6;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;

    let top = rect.bottom + gap;
    let placement = 'bottom';
    if (spaceBelow < mHeight + margin && spaceAbove > spaceBelow) {
      top = Math.max(margin, rect.top - mHeight - gap);
      placement = 'top';
    } else if (top + mHeight + margin > window.innerHeight) {
      top = Math.max(margin, window.innerHeight - mHeight - margin);
    }

    let left = align === 'left' ? rect.left : rect.right - mWidth;
    if (left + mWidth + margin > window.innerWidth) {
      left = window.innerWidth - mWidth - margin;
    }
    if (left < margin) {
      left = margin;
    }

    setCoords({ top, left, ready: true, placement });
  }, [menuWidth, align]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords((prev) => ({ ...prev, ready: false }));
      return;
    }
    updatePosition();
    const raf = requestAnimationFrame(() => {
      updatePosition();
    });
    return () => cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => updatePosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e) => {
      const t = e.target;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) {
        return;
      }
      onOpenChange(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onOpenChange(false);
        triggerRef.current?.querySelector('button')?.focus() || triggerRef.current?.focus();
        return;
      }

      if (!menuRef.current) return;
      const items = Array.from(
        menuRef.current.querySelectorAll('button:not(:disabled), a[href]')
      );
      if (!items.length) return;

      const currentIdx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = items[(currentIdx + 1) % items.length];
        next?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = items[(currentIdx - 1 + items.length) % items.length];
        prev?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange]);

  return (
    <div
      ref={triggerRef}
      className="relative inline-block text-left"
      onClick={(e) => e.stopPropagation()}
    >
      {trigger}
      {open &&
        typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={ariaLabel}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${menuWidth}px`,
              zIndex: 9999,
              opacity: coords.ready ? 1 : 0,
              fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
            }}
            className="rounded-xl bg-white shadow-xl border border-slate-200 py-1.5 text-left transition-opacity duration-75"
          >
            {children}
          </div>,
          document.body
        )}
    </div>
  );
}
