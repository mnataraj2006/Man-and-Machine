import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import ReactDOM from 'react-dom';

function isTriggerElementVisible(el) {
  if (!el || typeof el.getClientRects !== 'function') return false;
  const rects = el.getClientRects();
  if (!rects || rects.length === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

/**
 * Portal-based action dropdown menu that renders outside clipping containers
 * (overflow-hidden / overflow-x-auto / table wrappers), verifies trigger visibility
 * before mounting portals/listeners, automatically flips upward when space below
 * is limited, clamps within viewport bounds, repositions on scroll/resize,
 * and supports full keyboard navigation.
 */
export default function PortalActionMenu({
  open,
  onOpenChange,
  trigger,
  children,
  menuWidth = 224,
  align = 'right',
  ariaLabel = 'Actions menu',
  theme = 'light',
}) {
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [canRenderPortal, setCanRenderPortal] = useState(false);
  const [coords, setCoords] = useState({ top: -9999, left: -9999, ready: false, placement: 'bottom' });
  const readyRef = useRef(false);

  const focusTriggerButton = useCallback(() => {
    const btn = triggerRef.current?.querySelector('button, [role="button"], a[href]');
    if (btn && typeof btn.focus === 'function') {
      btn.focus();
    } else if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
      triggerRef.current.focus();
    }
  }, []);

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!isTriggerElementVisible(triggerEl)) {
      readyRef.current = false;
      setCanRenderPortal(false);
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const menuEl = menuRef.current;
    if (!menuEl) return;

    const rect = triggerEl.getBoundingClientRect();
    if (rect.bottom < -16 || rect.top > window.innerHeight + 16) {
      readyRef.current = false;
      onOpenChange(false);
      return;
    }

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

    readyRef.current = true;
    setCoords({ top, left, ready: true, placement });
  }, [menuWidth, align, onOpenChange]);

  useLayoutEffect(() => {
    if (!open) {
      readyRef.current = false;
      setCanRenderPortal(false);
      setCoords((prev) => ({ ...prev, ready: false }));
      return undefined;
    }

    if (!isTriggerElementVisible(triggerRef.current)) {
      readyRef.current = false;
      setCanRenderPortal(false);
      return undefined;
    }

    setCanRenderPortal(true);
    return undefined;
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !canRenderPortal) return undefined;
    updatePosition();
    const raf = requestAnimationFrame(() => {
      updatePosition();
    });
    return () => cancelAnimationFrame(raf);
  }, [open, canRenderPortal, updatePosition]);

  useEffect(() => {
    if (!open || !canRenderPortal) return undefined;
    const handleReposition = () => updatePosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [open, canRenderPortal, updatePosition]);

  useEffect(() => {
    if (!open || !canRenderPortal) return undefined;

    const handleOutside = (e) => {
      if (!readyRef.current) return;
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
        focusTriggerButton();
        return;
      }

      if (e.key === 'Tab') {
        onOpenChange(false);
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

    const handleNavigation = () => {
      onOpenChange(false);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handleNavigation);
    window.addEventListener('hashchange', handleNavigation);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handleNavigation);
      window.removeEventListener('hashchange', handleNavigation);
    };
  }, [open, canRenderPortal, onOpenChange, focusTriggerButton]);

  const themeClass =
    theme === 'dark'
      ? 'rounded-xl bg-[#16161A] shadow-2xl border border-[#2A2A32] py-1.5 text-left transition-opacity duration-75'
      : 'rounded-xl bg-white shadow-xl border border-slate-200 py-1.5 text-left transition-opacity duration-75';

  return (
    <div
      ref={triggerRef}
      className="relative inline-block text-left"
      onClick={(e) => e.stopPropagation()}
    >
      {trigger}
      {open &&
        canRenderPortal &&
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
              maxWidth: 'calc(100vw - 16px)',
              zIndex: 9999,
              opacity: coords.ready ? 1 : 0,
              pointerEvents: coords.ready ? 'auto' : 'none',
              fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
            }}
            className={themeClass}
          >
            {children}
          </div>,
          document.body
        )}
    </div>
  );
}
