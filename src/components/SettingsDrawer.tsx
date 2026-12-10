import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Download,
  FileJson,
  Loader2,
  LogIn,
  LogOut,
  Minus,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Timer,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import { POMODORO_SETTING_LIMITS, type PomodoroSettings } from '../utils/pomodoro';
import {
  SETTINGS_SECTIONS,
  getCloudStatusIndicator,
  resolveActiveSettingsSection,
  shouldCloseOnSwipe,
  type CloudSyncStatus,
  type SettingsSectionId,
} from '../utils/settingsDrawer';
import {
  SIDEBAR_AUTO_HIDE_DELAY_OPTIONS,
  type SidebarAutoHideDelaySeconds,
} from '../utils/sidebarAutoHide';

export interface SettingsDrawerProps {
  open: boolean;
  initialSection: SettingsSectionId;
  openNonce: number;
  confirmOpen: boolean;
  googleUser: GoogleAccountProfile | null;
  isGuest: boolean;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudError: string | null;
  isOnline: boolean;
  isRestoringBackup: boolean;
  rebuildingSummary: boolean;
  theme: 'light' | 'dark';
  sidebarAutoHideEnabled: boolean;
  sidebarAutoHideDelaySeconds: SidebarAutoHideDelaySeconds;
  pomodoroSettings: PomodoroSettings;
  activeCoursesCount: number;
  totalVideosCount: number;
  trashedCount: number;
  onClose: () => void;
  onRestoreFocus: () => void;
  onGoogleSignOut: () => Promise<void> | void;
  onEnterGoogleAuth: () => void;
  onResetGuestData: () => void;
  onSyncNow: () => void;
  onReloadFromCloud: () => void;
  onExportBackup: () => void;
  onSelectBackupFile: (file: File) => void | Promise<void>;
  onSetTheme: (theme: 'light' | 'dark') => void;
  onToggleSidebarAutoHide: () => void;
  onSelectSidebarAutoHideDelay: (seconds: SidebarAutoHideDelaySeconds) => void;
  onUpdatePomodoroSettings: (partial: Partial<PomodoroSettings>) => void;
  onOpenPomodoro: () => void;
  onRebuildSummary: () => void;
  onOpenTrash: () => void;
}

const TRANSITION_MS = 200;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el.classList.contains('sr-only')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function StepperRow({
  label,
  value,
  unit,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-xs font-medium text-ink-body">{label}</span>
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - step))}
          disabled={value <= min}
          aria-label={`${label} azalt`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-surface hover:bg-surface-hover text-ink disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <span className="min-w-[4.25rem] text-center font-mono text-xs font-semibold tabular-nums text-ink">
          {value} {unit}
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + step))}
          disabled={value >= max}
          aria-label={`${label} artır`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-surface hover:bg-surface-hover text-ink disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export const SettingsDrawer = memo(function SettingsDrawer({
  open,
  initialSection,
  openNonce,
  confirmOpen,
  googleUser,
  isGuest,
  cloudStatus,
  cloudLastSyncedAt,
  cloudError,
  isOnline,
  isRestoringBackup,
  rebuildingSummary,
  theme,
  sidebarAutoHideEnabled,
  sidebarAutoHideDelaySeconds,
  pomodoroSettings,
  activeCoursesCount,
  totalVideosCount,
  trashedCount,
  onClose,
  onRestoreFocus,
  onGoogleSignOut,
  onEnterGoogleAuth,
  onResetGuestData,
  onSyncNow,
  onReloadFromCloud,
  onExportBackup,
  onSelectBackupFile,
  onSetTheme,
  onToggleSidebarAutoHide,
  onSelectSidebarAutoHideDelay,
  onUpdatePomodoroSettings,
  onOpenPomodoro,
  onRebuildSummary,
  onOpenTrash,
}: SettingsDrawerProps) {
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [chipScrollEdges, setChipScrollEdges] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const chipsBarRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sectionRefs = useRef<Partial<Record<SettingsSectionId, HTMLElement | null>>>({});
  const chipRefs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({});
  const programmaticScrollUntilRef = useRef(0);
  const wasOpenRef = useRef(false);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'horizontal' | 'vertical' | null;
    lastDx: number;
    lastDy: number;
  } | null>(null);

  // Mount & 200ms slide animation lifecycle (instant when prefers-reduced-motion)
  useEffect(() => {
    const reduced = prefersReducedMotion();
    if (open) {
      setRendered(true);
      setDragOffsetX(0);
      setIsDragging(false);
      if (reduced) {
        setVisible(true);
        return;
      }
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setVisible(false);
    setDragOffsetX(0);
    setIsDragging(false);
    if (reduced) {
      setRendered(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, TRANSITION_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Body scroll lock while open
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, [open]);

  // Move focus into the dialog on open; restore focus to trigger (gear button) on close
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const raf = window.requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      onRestoreFocus();
    }
  }, [open, onRestoreFocus]);

  // Scroll to requested section when opening (or when switching target section while open)
  const scrollToSection = useCallback((sectionId: SettingsSectionId, instant = false) => {
    setActiveSection(sectionId);
    const body = scrollBodyRef.current;
    const target = sectionRefs.current[sectionId];
    if (!body || !target) return;

    const top = Math.max(0, target.offsetTop - 12);
    const behavior: ScrollBehavior = instant || prefersReducedMotion() ? 'auto' : 'smooth';
    programmaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 450 : 80);
    body.scrollTo({ top, behavior });
  }, []);

  useEffect(() => {
    if (!open || !rendered) return;
    setActiveSection(initialSection);
    const raf = window.requestAnimationFrame(() => {
      if (initialSection === 'account') {
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      } else {
        scrollToSection(initialSection, true);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, rendered, initialSection, openNonce, scrollToSection]);

  const updateChipScrollEdges = useCallback(() => {
    const el = chipsBarRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setChipScrollEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  // Keep the active section chip scrolled into view horizontally
  useEffect(() => {
    if (!open || !rendered) return;
    const chipEl = chipRefs.current[activeSection];
    if (chipEl) {
      chipEl.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    }
    const raf = window.requestAnimationFrame(updateChipScrollEdges);
    return () => window.cancelAnimationFrame(raf);
  }, [activeSection, open, rendered, updateChipScrollEdges]);

  useEffect(() => {
    if (!open || !rendered) return;
    const el = chipsBarRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateChipScrollEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, rendered, updateChipScrollEdges]);

  // Escape to close & Tab focus trap (yields to ConfirmActionModal when confirmOpen is true)
  useEffect(() => {
    if (!open || confirmOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && panelRef.current) {
        const focusables = getFocusableElements(panelRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !panelRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !panelRef.current.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, confirmOpen, onClose]);

  // Scroll-spy for section cards
  const handleBodyScroll = useCallback(() => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    const body = scrollBodyRef.current;
    if (!body) return;

    const offsets = SETTINGS_SECTIONS.map((s) => ({
      id: s.id,
      offsetTop: sectionRefs.current[s.id]?.offsetTop ?? 0,
    }));

    const nextActive = resolveActiveSettingsSection(
      body.scrollTop,
      body.clientHeight,
      body.scrollHeight,
      offsets
    );
    setActiveSection((prev) => (prev === nextActive ? prev : nextActive));
  }, []);

  // Touch swipe-right to close gesture
  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-settings-chips="true"], input, select, textarea')) {
      swipeRef.current = null;
      return;
    }
    const touch = e.touches[0];
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      lastDx: 0,
      lastDy: 0,
    };
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current;
    if (!swipe || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - swipe.startX;
    const dy = touch.clientY - swipe.startY;
    swipe.lastDx = dx;
    swipe.lastDy = dy;

    if (swipe.axis === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        swipe.axis = 'horizontal';
        setIsDragging(true);
      } else {
        swipe.axis = 'vertical';
        return;
      }
    }

    if (swipe.axis === 'horizontal') {
      setDragOffsetX(Math.max(0, dx));
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    const swipe = swipeRef.current;
    swipeRef.current = null;
    if (!swipe) return;

    const elapsedMs = Date.now() - swipe.startTime;
    const wasHorizontal = swipe.axis === 'horizontal';
    setIsDragging(false);

    if (
      wasHorizontal &&
      shouldCloseOnSwipe({
        deltaX: swipe.lastDx,
        deltaY: swipe.lastDy,
        elapsedMs,
      })
    ) {
      setDragOffsetX(0);
      onClose();
      return;
    }

    setDragOffsetX(0);
  }, [onClose]);

  const cloudIndicator = useMemo(
    () =>
      getCloudStatusIndicator({
        isGuest,
        isOnline,
        cloudStatus,
        cloudError,
        cloudLastSyncedAt,
      }),
    [isGuest, isOnline, cloudStatus, cloudError, cloudLastSyncedAt]
  );

  const handleBackupFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void onSelectBackupFile(file);
  };

  if (!rendered) return null;

  const displayName = isGuest || !googleUser ? 'Misafir Modu' : googleUser.displayName;
  const emailLabel =
    isGuest || !googleUser ? 'Yerel test alanı · Bulut kapalı' : googleUser.email;
  const photoURL = isGuest || !googleUser ? null : googleUser.photoURL;
  const initial = (displayName || emailLabel || 'M').slice(0, 1).toUpperCase();

  const dotColorClass =
    cloudIndicator.tone === 'green'
      ? 'bg-success'
      : cloudIndicator.tone === 'red'
        ? 'bg-danger'
        : 'bg-warning';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      data-testid="settings-drawer-root"
    >
      {/* 15% dark backdrop scrim */}
      <div
        data-testid="settings-drawer-backdrop"
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-black/15 transition-opacity duration-200 motion-reduce:transition-none ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-edge Slide-Over Drawer */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-drawer-title"
        data-testid="settings-drawer-panel"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={
          isDragging && dragOffsetX > 0
            ? { transform: `translate3d(${dragOffsetX}px, 0, 0)` }
            : undefined
        }
        className={`relative z-10 flex h-full w-full max-w-[420px] sm:max-w-[440px] flex-col border-l border-line-strong bg-page shadow-2xl will-change-transform ${
          isDragging
            ? 'transition-none'
            : 'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none'
        } ${visible ? 'translate-x-0' : 'translate-x-full'}`}
      >
        {/* Sticky Header + Horizontally Scrollable Section Chips */}
        <div className="shrink-0 border-b border-line bg-surface">
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal
                className="h-4 w-4 text-primary dark:text-accent shrink-0"
                aria-hidden="true"
              />
              <h2
                id="settings-drawer-title"
                className="font-display text-lg font-bold tracking-tight text-ink truncate"
              >
                Ayarlar
              </h2>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              data-testid="settings-drawer-close"
              aria-label="Ayarları kapat"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="relative">
            <div
              ref={chipsBarRef}
              data-settings-chips="true"
              role="navigation"
              aria-label="Ayar bölümleri"
              onScroll={updateChipScrollEdges}
              onWheel={(e) => {
                const el = e.currentTarget;
                if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  el.scrollLeft += e.deltaY;
                }
              }}
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-4 pb-3 scroll-smooth"
            >
              {SETTINGS_SECTIONS.map((section) => {
                const isActive = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    ref={(el) => {
                      chipRefs.current[section.id] = el;
                    }}
                    type="button"
                    data-testid={`settings-chip-${section.id}`}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => scrollToSection(section.id)}
                    className={`inline-flex min-h-[32px] shrink-0 items-center rounded-lg px-2.5 py-1 text-xs transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-primary text-on-primary font-semibold shadow-xs'
                        : 'bg-surface-hover/75 text-ink-body hover:bg-surface-hover hover:text-ink font-medium'
                    }`}
                  >
                    {section.label}
                  </button>
                );
              })}
            </div>
            {chipScrollEdges.left && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 bottom-3 w-6 bg-gradient-to-r from-surface to-transparent"
              />
            )}
            {chipScrollEdges.right && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 bottom-3 w-7 bg-gradient-to-l from-surface to-transparent"
              />
            )}
          </div>
        </div>

        {/* Scrollable Stacked Section Cards */}
        <div
          ref={scrollBodyRef}
          onScroll={handleBodyScroll}
          data-testid="settings-drawer-body"
          className="relative flex-1 overflow-y-auto px-4 py-4 space-y-3.5"
        >
          {/* 1. Hesap */}
          <section
            id="settings-section-account"
            data-testid="settings-section-account"
            ref={(el) => {
              sectionRefs.current.account = el;
            }}
            aria-labelledby="settings-heading-account"
            className="rounded-xl border border-line bg-surface p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="settings-heading-account"
                className="font-display text-sm font-bold text-ink"
              >
                Hesap
              </h3>
              <span className="text-xs text-ink-muted">
                {isGuest ? 'Misafir' : 'Google Hesabı'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0 bg-line"
                />
              ) : (
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary text-sm font-semibold text-on-primary shrink-0">
                  {isGuest ? <UserRound className="h-5 w-5" aria-hidden="true" /> : initial}
                </span>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink truncate">{displayName}</p>
                <p className="text-xs text-ink-muted truncate">{emailLabel}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              {isGuest && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEnterGoogleAuth();
                  }}
                  className="inline-flex min-h-[36px] w-full items-center justify-center gap-2 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Google ile Giriş Yap</span>
                </button>
              )}

              <button
                type="button"
                data-testid="settings-signout-btn"
                onClick={() => {
                  onClose();
                  void onGoogleSignOut();
                }}
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-1.5 text-xs font-medium text-ink-body hover:border-danger-line hover:bg-danger-soft hover:text-danger-ink transition-colors whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isGuest ? 'Misafir Modundan Çık' : 'Oturumu Kapat'}</span>
              </button>
            </div>
          </section>

          {/* 2. Eşitleme */}
          <section
            id="settings-section-sync"
            data-testid="settings-section-sync"
            ref={(el) => {
              sectionRefs.current.sync = el;
            }}
            aria-labelledby="settings-heading-sync"
            className="rounded-xl border border-line bg-surface p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {isGuest || !isOnline ? (
                  <CloudOff className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                ) : (
                  <Cloud
                    className="h-4 w-4 text-primary dark:text-accent shrink-0"
                    aria-hidden="true"
                  />
                )}
                <h3
                  id="settings-heading-sync"
                  className="font-display text-sm font-bold text-ink"
                >
                  Eşitleme
                </h3>
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-body shrink-0">
                <span
                  aria-hidden="true"
                  className={`inline-block h-2 w-2 rounded-full ${dotColorClass}`}
                />
                <span>{cloudIndicator.shortLabel}</span>
              </span>
            </div>

            <div className="text-xs text-ink-muted space-y-1.5 leading-relaxed">
              <p className="flex items-start gap-1.5 tabular-nums text-ink-body leading-relaxed">
                {!isGuest && (cloudStatus === 'loading' || cloudStatus === 'syncing') && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin text-primary shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <span>{cloudIndicator.detailText}</span>
              </p>

              {!isGuest && cloudError && (
                <p role="alert" className="text-danger-ink leading-snug">
                  {cloudError}
                </p>
              )}
            </div>

            {isGuest ? (
              <p className="text-xs text-ink-muted leading-relaxed">
                Verilerini cihazlar arasında eşitlemek için Google hesabınla giriş yapabilirsin.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={cloudStatus === 'loading' || cloudStatus === 'syncing'}
                  onClick={onSyncNow}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${cloudStatus === 'syncing' ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{cloudStatus === 'syncing' ? 'Kaydediliyor...' : 'Buluta Kaydet'}</span>
                </button>
                <button
                  type="button"
                  disabled={cloudStatus === 'loading' || cloudStatus === 'syncing'}
                  onClick={onReloadFromCloud}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${cloudStatus === 'loading' ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{cloudStatus === 'loading' ? 'Alınıyor...' : 'Buluttan Yenile'}</span>
                </button>
              </div>
            )}
          </section>

          {/* 3. Yedekleme */}
          <section
            id="settings-section-backup"
            data-testid="settings-section-backup"
            ref={(el) => {
              sectionRefs.current.backup = el;
            }}
            aria-labelledby="settings-heading-backup"
            className="rounded-xl border border-line bg-surface p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileJson
                  className="h-4 w-4 text-primary dark:text-accent shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="settings-heading-backup"
                  className="font-display text-sm font-bold text-ink"
                >
                  Yedekleme
                </h3>
              </div>
              {isRestoringBackup && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-primary shrink-0"
                  aria-hidden="true"
                />
              )}
            </div>

            <p className="text-xs text-ink-muted leading-relaxed">
              İnternet veya bulut erişimi olmadığında verilerini tek bir JSON dosyasıyla saklayıp geri yükle.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileChange}
              aria-label="JSON yedek dosyası seç"
              data-testid="settings-backup-file-input"
              className="sr-only"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={onExportBackup}
                data-testid="settings-export-backup-btn"
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yedek Al</span>
              </button>

              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => fileInputRef.current?.click()}
                data-testid="settings-import-backup-btn"
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {isRestoringBackup ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isRestoringBackup ? 'Yükleniyor...' : 'Geri Yükle'}</span>
              </button>
            </div>
          </section>

          {/* 4. Görünüm */}
          <section
            id="settings-section-appearance"
            data-testid="settings-section-appearance"
            ref={(el) => {
              sectionRefs.current.appearance = el;
            }}
            aria-labelledby="settings-heading-appearance"
            className="rounded-xl border border-line bg-surface p-4 space-y-3.5"
          >
            <h3
              id="settings-heading-appearance"
              className="font-display text-sm font-bold text-ink"
            >
              Görünüm
            </h3>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-ink-body">Tema</span>
              <div
                role="group"
                aria-label="Tema seçimi"
                className="grid grid-cols-2 gap-1.5 rounded-lg bg-surface-hover/70 p-1"
              >
                <button
                  type="button"
                  aria-pressed={theme === 'light'}
                  onClick={() => onSetTheme('light')}
                  data-testid="settings-theme-light"
                  className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                    theme === 'light'
                      ? 'bg-surface text-ink font-semibold shadow-xs'
                      : 'text-ink-muted hover:text-ink font-medium'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Açık Tema</span>
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'dark'}
                  onClick={() => onSetTheme('dark')}
                  data-testid="settings-theme-dark"
                  className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                    theme === 'dark'
                      ? 'bg-surface text-ink font-semibold shadow-xs'
                      : 'text-ink-muted hover:text-ink font-medium'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span>Koyu Tema</span>
                </button>
              </div>
            </div>

            <div className="border-t border-line pt-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <PanelLeft
                    className="h-4 w-4 text-primary dark:text-accent shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <span
                      id="settings-sidebar-autohide-label"
                      className="block text-xs font-medium text-ink-body"
                    >
                      Kenar çubuğunu otomatik gizle
                    </span>
                    <span className="block text-[11px] text-ink-muted leading-snug mt-0.5">
                      {sidebarAutoHideEnabled
                        ? "Çalışma Ortamı'nda 2,5 sn olarak uygulanır"
                        : 'Manuel kapatana kadar açık kalır'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={sidebarAutoHideEnabled}
                  aria-labelledby="settings-sidebar-autohide-label"
                  onClick={onToggleSidebarAutoHide}
                  data-testid="settings-sidebar-autohide-switch"
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    sidebarAutoHideEnabled
                      ? 'bg-primary'
                      : 'bg-line-strong dark:bg-surface-hover'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150 motion-reduce:transition-none ${
                      sidebarAutoHideEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div
                className={`space-y-1.5 transition-opacity ${
                  sidebarAutoHideEnabled ? 'opacity-100' : 'opacity-50'
                }`}
              >
                <span className="block text-xs font-medium text-ink-body">
                  Gizlenme süresi
                </span>
                <div
                  role="group"
                  aria-label="Kenar çubuğu gizlenme süresi"
                  className="grid grid-cols-3 gap-1.5 rounded-lg bg-surface-hover/70 p-1"
                >
                  {SIDEBAR_AUTO_HIDE_DELAY_OPTIONS.map((sec) => {
                    const isActive = sidebarAutoHideDelaySeconds === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={!sidebarAutoHideEnabled}
                        aria-pressed={isActive}
                        onClick={() => onSelectSidebarAutoHideDelay(sec)}
                        data-testid={`settings-sidebar-delay-${sec}`}
                        className={`inline-flex min-h-[34px] items-center justify-center rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors whitespace-nowrap disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-surface text-ink dark:text-accent font-semibold shadow-xs'
                            : 'text-ink-muted hover:text-ink font-medium'
                        }`}
                      >
                        {sec} sn
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* 5. Çalışma */}
          <section
            id="settings-section-study"
            data-testid="settings-section-study"
            ref={(el) => {
              sectionRefs.current.study = el;
            }}
            aria-labelledby="settings-heading-study"
            className="rounded-xl border border-line bg-surface p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Timer
                  className="h-4 w-4 text-primary dark:text-accent shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="settings-heading-study"
                  className="font-display text-sm font-bold text-ink"
                >
                  Çalışma
                </h3>
              </div>
              <span className="text-[11px] text-ink-muted">Odak Sayacı</span>
            </div>

            <div className="divide-y divide-line">
              <StepperRow
                label="Odak süresi"
                value={pomodoroSettings.focusMinutes}
                unit="dk"
                min={POMODORO_SETTING_LIMITS.focusMinutes.min}
                max={POMODORO_SETTING_LIMITS.focusMinutes.max}
                step={5}
                onChange={(focusMinutes) => onUpdatePomodoroSettings({ focusMinutes })}
              />
              <StepperRow
                label="Kısa mola"
                value={pomodoroSettings.shortBreakMinutes}
                unit="dk"
                min={POMODORO_SETTING_LIMITS.shortBreakMinutes.min}
                max={POMODORO_SETTING_LIMITS.shortBreakMinutes.max}
                onChange={(shortBreakMinutes) => onUpdatePomodoroSettings({ shortBreakMinutes })}
              />
              <StepperRow
                label="Uzun mola"
                value={pomodoroSettings.longBreakMinutes}
                unit="dk"
                min={POMODORO_SETTING_LIMITS.longBreakMinutes.min}
                max={POMODORO_SETTING_LIMITS.longBreakMinutes.max}
                step={5}
                onChange={(longBreakMinutes) => onUpdatePomodoroSettings({ longBreakMinutes })}
              />
              <StepperRow
                label="Uzun mola sıklığı"
                value={pomodoroSettings.longBreakEvery}
                unit="blok"
                min={POMODORO_SETTING_LIMITS.longBreakEvery.min}
                max={POMODORO_SETTING_LIMITS.longBreakEvery.max}
                onChange={(longBreakEvery) => onUpdatePomodoroSettings({ longBreakEvery })}
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-line">
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink">Video durunca duraklat</p>
                <p className="text-[11px] text-ink-muted">
                  Çalışma ortamında video durursa sayacı beklet
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pomodoroSettings.pauseWithVideo}
                onClick={() =>
                  onUpdatePomodoroSettings({ pauseWithVideo: !pomodoroSettings.pauseWithVideo })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  pomodoroSettings.pauseWithVideo ? 'bg-primary' : 'bg-line-strong'
                }`}
              >
                <span className="sr-only">Video durunca sayacı duraklat</span>
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                    pomodoroSettings.pauseWithVideo ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenPomodoro}
              className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors whitespace-nowrap"
            >
              <Timer className="h-3.5 w-3.5 text-primary dark:text-accent" aria-hidden="true" />
              <span>Odak Sayacını Aç</span>
            </button>
          </section>

          {/* 6. Veri */}
          <section
            id="settings-section-data"
            data-testid="settings-section-data"
            ref={(el) => {
              sectionRefs.current.data = el;
            }}
            aria-labelledby="settings-heading-data"
            className="rounded-xl border border-line bg-surface p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="settings-heading-data"
                className="font-display text-sm font-bold text-ink"
              >
                Veri
              </h3>
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {activeCoursesCount} ders · {totalVideosCount} video
              </span>
            </div>

            <p className="text-xs text-ink-muted leading-relaxed">
              Çalışma özetini ders kayıtlarından yenileyebilir veya silinen listeleri çöp kutusundan yönetebilirsin.
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={rebuildingSummary}
                onClick={onRebuildSummary}
                data-testid="settings-rebuild-summary-btn"
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${rebuildingSummary ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {rebuildingSummary
                    ? 'Özet yeniden oluşturuluyor...'
                    : 'Çalışma Özetini Yeniden Oluştur'}
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenTrash}
                data-testid="settings-open-trash-btn"
                className="inline-flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Trash2 className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                  <span>Çöp Kutusunu Aç</span>
                </span>
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  {trashedCount}
                </span>
              </button>

              {isGuest && (
                <button
                  type="button"
                  data-testid="guest-reset-data-btn"
                  onClick={onResetGuestData}
                  className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-warning-line bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning-ink hover:bg-warning-soft/80 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Örnek Verileri Sıfırla</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
});
