import { memo } from 'react';

interface AppSplashScreenProps {
  statusText?: string;
}

/**
 * Full-screen branded launch screen that matches the pre-hydration
 * HTML splash in index.html so the PWA startup transition has zero visual jump.
 */
export const AppSplashScreen = memo(function AppSplashScreen({
  statusText = 'Oturum doğrulanıyor...',
}: AppSplashScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="pwa-splash-screen"
      className="min-h-dvh flex flex-col items-center justify-between px-6 pt-8 pb-[max(24px,env(safe-area-inset-bottom))] bg-page text-ink"
    >
      <div aria-hidden="true" />

      <div className="flex flex-col items-center justify-center gap-[18px] text-center">
        <div className="h-[76px] w-[76px] rounded-[20px] p-1.5 bg-surface border border-line-strong dark:border-line shadow-[0_12px_28px_-12px_rgba(11,43,51,0.22)] dark:shadow-[0_12px_28px_-12px_rgba(0,0,0,0.55)] flex items-center justify-center">
          <img
            src="/favicon.svg"
            alt="DersRotası"
            className="h-16 w-16 rounded-[14px] object-cover"
          />
        </div>

        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight leading-tight">
            DersRotası
          </h1>
          <p className="mt-1 text-[13px] font-medium text-ink-muted">
            {statusText}
          </p>
        </div>

        <div
          aria-hidden="true"
          className="w-44 h-1 rounded-full bg-line dark:bg-surface-hover overflow-hidden"
        >
          <div className="h-full w-[45%] rounded-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent dr-progress-bar" />
        </div>
      </div>

      <p className="text-xs sm:text-sm text-ink-muted text-center">
        Kişisel Video Ders & Çalışma Takip Uygulaması
      </p>
    </div>
  );
});

/**
 * Structured skeleton matching HomeDashboardView while Firestore cloud data loads.
 */
export const WorkspaceLoadingSkeleton = memo(function WorkspaceLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Çalışma alanı yükleniyor"
      data-testid="workspace-loading-skeleton"
      className="space-y-7"
    >
      {/* Top quiet loading indicator */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="h-6 w-48 rounded-md bg-line/70 dark:bg-surface-hover animate-pulse" />
          <p className="text-xs sm:text-sm font-medium text-ink-muted">
            Derslerin ve çalışma programın hazırlanıyor...
          </p>
        </div>
        <div
          aria-hidden="true"
          className="w-36 h-1 rounded-full bg-line dark:bg-surface-hover overflow-hidden"
        >
          <div className="h-full w-[45%] rounded-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent dr-progress-bar" />
        </div>
      </div>

      {/* Hero continue-watching card skeleton */}
      <div
        aria-hidden="true"
        className="rounded-xl border border-line-strong dark:border-line bg-surface p-5 sm:p-6 space-y-4 animate-pulse"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2.5 flex-1">
            <div className="h-3.5 w-36 rounded bg-surface-tint" />
            <div className="h-6 w-3/4 max-w-md rounded bg-line/80 dark:bg-line" />
            <div className="h-3.5 w-52 rounded bg-surface-tint" />
          </div>
          <div className="h-10 w-44 rounded-lg bg-primary/15 dark:bg-primary/20 shrink-0" />
        </div>
        <div className="h-1.5 w-full rounded-full bg-surface-tint" />
      </div>

      {/* Daily plan list skeleton */}
      <div
        aria-hidden="true"
        className="rounded-xl border border-line bg-surface divide-y divide-line animate-pulse"
      >
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="h-5 w-5 rounded bg-surface-tint shrink-0" />
              <div className="space-y-1.5 flex-1 max-w-md">
                <div className="h-4 w-4/5 rounded bg-line/80 dark:bg-line" />
                <div className="h-3 w-1/2 rounded bg-surface-tint" />
              </div>
            </div>
            <div className="h-4 w-14 rounded bg-surface-tint shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
});
