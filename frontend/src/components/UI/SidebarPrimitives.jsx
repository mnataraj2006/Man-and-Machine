import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';

/**
 * Portal-based floating tooltip for collapsed sidebar items.
 * Renders outside scrollable <nav> containers using fixed viewport coordinates
 * so it is never clipped by overflow-y: auto / overflow-x: hidden.
 */
export function SidebarTooltip({ label, enabled = false, children, className = '' }) {
  const triggerRef = useRef(null);
  const [coords, setCoords] = useState(null);

  const show = useCallback(() => {
    if (!enabled || !label || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const clampedTop = Math.min(
      Math.max(16, rect.top + rect.height / 2),
      window.innerHeight - 16
    );
    setCoords({
      left: rect.right + 10,
      top: clampedTop,
    });
  }, [enabled, label]);

  const hide = useCallback(() => setCoords(null), []);

  useEffect(() => {
    if (!enabled) setCoords(null);
  }, [enabled]);

  useEffect(() => {
    if (!coords) return undefined;
    const handleScrollOrResize = () => setCoords(null);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setCoords(null);
    };
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [coords]);

  return (
    <div
      ref={triggerRef}
      className={className}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={hide}
    >
      {children}
      {enabled &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            aria-hidden="true"
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              transform: 'translateY(-50%)',
              zIndex: 120,
            }}
            className="pointer-events-none select-none whitespace-nowrap rounded-md border border-[#2A2A32] bg-[#09090B] px-2.5 py-1.5 text-[11px] font-medium leading-none text-[#F5F5F7] shadow-lg"
          >
            {label}
          </div>,
          document.body
        )}
    </div>
  );
}

/**
 * Portal-based floating flyout menu for collapsed sidebar submenus (e.g. Finance, More).
 * Renders via position: fixed so scrollable <nav> containers never clip it,
 * and clamps vertically inside the viewport.
 */
export function SidebarFlyout({ anchorEl, open, onClose, title, ariaLabel, children }) {
  const flyoutRef = useRef(null);
  const [pos, setPos] = useState(null);

  const updatePosition = useCallback(() => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const menuEl = flyoutRef.current;
    const menuHeight = menuEl ? menuEl.offsetHeight : 260;
    const margin = 12;
    const maxTop = Math.max(margin, window.innerHeight - menuHeight - margin);
    const clampedTop = Math.min(Math.max(margin, rect.top - 4), maxTop);
    setPos({
      left: rect.right + 10,
      top: clampedTop,
      maxHeight: Math.max(160, window.innerHeight - margin * 2),
    });
  }, [anchorEl]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    const handlePointerDown = (e) => {
      if (
        flyoutRef.current?.contains(e.target) ||
        anchorEl?.contains?.(e.target)
      ) {
        return;
      }
      onClose?.();
    };
    const handleResize = () => updatePosition();
    const handleScroll = (e) => {
      if (flyoutRef.current?.contains(e.target)) return;
      onClose?.();
    };

    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, anchorEl, onClose, updatePosition]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={flyoutRef}
      role="menu"
      aria-label={ariaLabel || title}
      style={{
        position: 'fixed',
        left: pos ? `${pos.left}px` : '-9999px',
        top: pos ? `${pos.top}px` : '-9999px',
        maxHeight: pos ? `${pos.maxHeight}px` : 'calc(100dvh - 24px)',
        zIndex: 110,
      }}
      className="w-52 overflow-y-auto overflow-x-hidden rounded-lg border border-[var(--border-primary,#2A2A32)] bg-[var(--bg-card,#16161A)] py-1.5 shadow-xl mm-sidebar-scroll"
      onClick={(e) => e.stopPropagation()}
    >
      {title && (
        <div className="mb-1 border-b border-[var(--border-secondary,#202027)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted,#9CA0A8)]">
          {title}
        </div>
      )}
      {children}
    </div>,
    document.body
  );
}

/**
 * Automatically scrolls the active nav item ([aria-current="page"]) into view
 * inside a scrollable sidebar <nav> container when it is outside the visible area.
 */
export function useActiveNavScroll(navRef, activeKey, collapsed = false) {
  const isFirstRunRef = useRef(true);

  useEffect(() => {
    const container = navRef.current;
    if (!container) return undefined;

    const rafId = requestAnimationFrame(() => {
      const activeEl = container.querySelector('[aria-current="page"]');
      if (!activeEl) return;

      const containerRect = container.getBoundingClientRect();
      const itemRect = activeEl.getBoundingClientRect();
      const pad = 12;

      const isAbove = itemRect.top < containerRect.top + pad;
      const isBelow = itemRect.bottom > containerRect.bottom - pad;

      if (isAbove || isBelow) {
        activeEl.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: isFirstRunRef.current ? 'auto' : 'smooth',
        });
      }
      isFirstRunRef.current = false;
    });

    return () => cancelAnimationFrame(rafId);
  }, [navRef, activeKey, collapsed]);
}
