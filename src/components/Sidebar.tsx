import React, { memo } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  LayoutGrid,
  Library,
  ListVideo,
  MonitorPlay,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { ActiveView } from '../types/study';
import {
  isSidebarTextInputElement,
  shouldRunSidebarAutoCloseTimer,
} from '../utils/sidebarAutoHide';

interface SidebarProps {
  coursesCount: number;
  activeView: ActiveView;
  theme: 'light' | 'dark';
  open: boolean;
  autoHideEnabled: boolean;
  autoHideDelayMs: number;
  hasBlockingOverlay?: boolean;
  onClose: () => void;
  onSelectView: (view: ActiveView) => void;
  onToggleTheme: () => void;
  settingsOpen?: boolean;
  settingsTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  onOpenSettings: (opener?: HTMLElement | null) => void;
}

const SIDEBAR_ANIMATION_MS = 220;

const NAV_ITEMS: {
  id: ActiveView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'home', label: 'Ana Sayfa', icon: CalendarCheck },
  { id: 'playlists', label: 'Oynatma Listeleri', icon: Library },
  { id: 'schedule', label: 'Çalışma Çizelgesi', icon: CalendarDays },
  { id: 'videos', label: 'Video Listesi', icon: ListVideo },
  { id: 'studio', label: 'Çalışma Ortamı', icon: MonitorPlay },
  { id: 'tools', label: 'Araçlar', icon: LayoutGrid },
];

export const Sidebar = memo(function Sidebar({
  coursesCount,
  activeView,
  theme,
  open,
  autoHideEnabled,
  autoHideDelayMs,
  hasBlockingOverlay = false,
  onClose,
  onSelectView,
  onToggleTheme,
  settingsOpen = false,
  settingsTriggerRef,
  onOpenSettings,
}: SidebarProps) {
  const [isInputFocused, setIsInputFocused] = React.useState<boolean>(false);
  const [isTouchActive, setIsTouchActive] = React.useState<boolean>(false);
  const asideRef = React.useRef<HTMLElement | null>(null);
  const autoCloseTimerRef = React.useRef<number | null>(null);
  const [rendered, setRendered] = React.useState<boolean>(open);
  const [visible, setVisible] = React.useState<boolean>(open);

  const clearAutoCloseTimer = React.useCallback(() => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  }, []);

  const scheduleAutoClose = React.useCallback(() => {
    clearAutoCloseTimer();
    if (
      !shouldRunSidebarAutoCloseTimer({
        isOpen: open,
        autoHideEnabled,
        isEditingCourse: false,
        isInputFocused,
        isCourseMenuOpen: false,
        hasBlockingOverlay,
        isTouchActive,
      })
    ) {
      return;
    }
    autoCloseTimerRef.current = window.setTimeout(() => {
      autoCloseTimerRef.current = null;
      onClose();
    }, autoHideDelayMs);
  }, [
    clearAutoCloseTimer,
    open,
    autoHideEnabled,
    isInputFocused,
    hasBlockingOverlay,
    isTouchActive,
    autoHideDelayMs,
    onClose,
  ]);

  const closeNow = React.useCallback(() => {
    clearAutoCloseTimer();
    onClose();
  }, [clearAutoCloseTimer, onClose]);

  // Inactivity auto-close timer (paused when disabled, input focused, overlay open, or touch active)
  React.useEffect(() => {
    scheduleAutoClose();
    return () => clearAutoCloseTimer();
  }, [scheduleAutoClose, clearAutoCloseTimer]);

  // Release touch pause safely even if the finger drags off the sidebar before lifting
  React.useEffect(() => {
    if (!isTouchActive) return;
    const handleTouchRelease = () => {
      setIsTouchActive(false);
    };
    window.addEventListener('touchend', handleTouchRelease, { passive: true });
    window.addEventListener('touchcancel', handleTouchRelease, { passive: true });
    window.addEventListener('pointerup', handleTouchRelease, { passive: true });
    window.addEventListener('pointercancel', handleTouchRelease, { passive: true });
    return () => {
      window.removeEventListener('touchend', handleTouchRelease);
      window.removeEventListener('touchcancel', handleTouchRelease);
      window.removeEventListener('pointerup', handleTouchRelease);
      window.removeEventListener('pointercancel', handleTouchRelease);
    };
  }, [isTouchActive]);

  // Smooth 220ms slide-in/out lifecycle across all viewports (instant on reduced motion)
  React.useEffect(() => {
    if (!open) {
      setIsInputFocused(false);
      setIsTouchActive(false);
      setVisible(false);
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        setRendered(false);
        return;
      }
      const timer = window.setTimeout(() => setRendered(false), SIDEBAR_ANIMATION_MS);
      return () => window.clearTimeout(timer);
    }

    setRendered(true);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setVisible(true);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setVisible(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [open]);

  // Escape closes the side panel when not blocked by an overlay
  React.useEffect(() => {
    if (!open || hasBlockingOverlay) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeNow();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, hasBlockingOverlay, closeNow]);

  if (!rendered) return null;

  return (
    <div data-testid="sidebar-root" className="fixed inset-0 z-40 flex">
      <div
        data-testid="sidebar-backdrop"
        aria-hidden="true"
        onClick={closeNow}
        className={`fixed inset-0 bg-black/15 transition-opacity duration-[220ms] ease-out motion-reduce:transition-none ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <aside
        ref={asideRef}
        data-testid="sidebar-panel"
        data-auto-hide-enabled={autoHideEnabled ? 'true' : 'false'}
        data-auto-close-delay-ms={autoHideDelayMs}
        aria-label="Yan menü"
        onTouchStart={() => {
          clearAutoCloseTimer();
          setIsTouchActive(true);
        }}
        onTouchEnd={() => setIsTouchActive(false)}
        onTouchCancel={() => setIsTouchActive(false)}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || e.pointerType === 'pen') {
            clearAutoCloseTimer();
            setIsTouchActive(true);
          } else {
            scheduleAutoClose();
          }
        }}
        onWheel={scheduleAutoClose}
        onKeyDown={scheduleAutoClose}
        onFocusCapture={(e) => {
          if (isSidebarTextInputElement(e.target)) {
            clearAutoCloseTimer();
            setIsInputFocused(true);
          } else {
            setIsInputFocused(false);
            scheduleAutoClose();
          }
        }}
        onBlurCapture={(e) => {
          const next = e.relatedTarget;
          if (
            next instanceof Node &&
            asideRef.current?.contains(next) &&
            isSidebarTextInputElement(next)
          ) {
            setIsInputFocused(true);
          } else {
            setIsInputFocused(false);
          }
        }}
        className={`relative z-10 w-[264px] max-w-[85vw] h-full shadow-2xl will-change-transform transition-transform duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          visible ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-full flex-col bg-surface border-r border-line">
          {/* Brand header */}
          <div className="flex h-16 items-center justify-between gap-2 px-5 border-b border-line shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/favicon.svg"
                alt="DersRotası"
                className="h-7 w-7 rounded-lg shrink-0 object-cover shadow-xs"
              />
              <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap">
                DersRotası
              </span>
            </div>
            <button
              type="button"
              onClick={closeNow}
              aria-label="Yan paneli kapat"
              data-testid="sidebar-close-btn"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Minimal Primary Navigation */}
          <nav
            aria-label="Ana menü"
            onScroll={scheduleAutoClose}
            className="flex-1 overflow-y-auto px-3 py-3 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectView(item.id);
                    closeNow();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  data-testid={`sidebar-nav-${item.id}`}
                  className={`flex min-h-[42px] w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-primary text-on-primary'
                      : 'text-ink-body hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'playlists' && coursesCount > 0 && (
                    <span
                      className={`font-mono text-xs tabular-nums shrink-0 ${
                        isActive ? 'text-on-primary/85' : 'text-ink-muted'
                      }`}
                    >
                      {coursesCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom settings gear & quick theme toggle */}
          <div className="border-t border-line p-3 shrink-0 flex items-center gap-1.5">
            <button
              ref={settingsTriggerRef}
              type="button"
              onClick={(e) => {
                clearAutoCloseTimer();
                onOpenSettings(e.currentTarget);
              }}
              aria-haspopup="dialog"
              aria-expanded={settingsOpen}
              data-testid="sidebar-settings-trigger"
              className={`flex min-h-[38px] flex-1 items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                settingsOpen
                  ? 'bg-primary-soft text-primary dark:text-accent font-semibold'
                  : 'text-ink-body hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Ayarlar</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
              title={theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-body hover:bg-surface-hover transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-accent" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-primary" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
});
