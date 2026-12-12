import React, { memo } from 'react';
import { Menu } from 'lucide-react';
import type { ActiveView, CoursePlaylist } from '../types/study';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import type { SettingsSectionId } from '../utils/settingsDrawer';
import type { UsePomodoroTimerResult } from '../hooks/usePomodoroTimer';
import { HeaderCourseSwitcher } from './HeaderCourseSwitcher';
import { PomodoroHeaderBadge } from './PomodoroHeaderBadge';
import { PWAInstallButton } from './PWAInstallButton';
import { UserProfileMenu, type CloudSyncStatus } from './UserProfileMenu';

const VIEW_LABELS: Record<ActiveView, string> = {
  home: 'Ana Sayfa',
  playlists: 'Oynatma Listeleri',
  schedule: 'Çalışma Çizelgesi',
  videos: 'Video Listesi',
  studio: 'Çalışma Ortamı',
  tools: 'Araçlar',
};

interface AppHeaderProps {
  activeView: ActiveView;
  activeCourses: CoursePlaylist[];
  activeCourse: CoursePlaylist | null;
  sidebarOpen: boolean;
  sidebarToggleBtnRef: React.RefObject<HTMLButtonElement | null>;
  pomodoroOpen: boolean;
  pomodoroTimer: UsePomodoroTimerResult;
  googleUser: GoogleAccountProfile | null;
  isGuest: boolean;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudError: string | null;
  isOnline: boolean;
  isRestoringBackup: boolean;
  settingsOpen: boolean;
  onToggleSidebar: () => void;
  onSelectCourse: (courseId: string) => void;
  onOpenPomodoro: () => void;
  onOpenSettings: (section?: SettingsSectionId, opener?: HTMLElement | null) => void;
}

export const AppHeader = memo(function AppHeader({
  activeView,
  activeCourses,
  activeCourse,
  sidebarOpen,
  sidebarToggleBtnRef,
  pomodoroOpen,
  pomodoroTimer,
  googleUser,
  isGuest,
  cloudStatus,
  cloudLastSyncedAt,
  cloudError,
  isOnline,
  isRestoringBackup,
  settingsOpen,
  onToggleSidebar,
  onSelectCourse,
  onOpenPomodoro,
  onOpenSettings,
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 bg-surface/95 backdrop-blur-xs border-b border-line shrink-0">
      <div className="flex flex-1 items-center gap-3 min-w-0">
        <button
          ref={sidebarToggleBtnRef}
          type="button"
          onClick={onToggleSidebar}
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? 'Yan paneli kapat' : 'Yan paneli aç'}
          title={sidebarOpen ? 'Yan paneli kapat' : 'Yan paneli aç'}
          data-testid="sidebar-toggle-btn"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong bg-surface dark:bg-surface-hover text-ink-body hover:bg-surface-hover dark:hover:bg-line hover:text-ink transition-colors shrink-0"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>
        <nav aria-label="Konum" className="flex items-center gap-2 text-sm min-w-0">
          <span className="font-semibold sm:font-medium text-ink sm:text-ink-muted whitespace-nowrap shrink-0">
            {VIEW_LABELS[activeView]}
          </span>
          {activeCourse &&
            activeView !== 'home' &&
            activeView !== 'playlists' &&
            activeView !== 'tools' && (
              <>
                <span
                  aria-hidden="true"
                  className="hidden sm:inline text-line-strong dark:text-brand-navy"
                >
                  /
                </span>
                <HeaderCourseSwitcher
                  courses={activeCourses}
                  activeCourse={activeCourse}
                  onSelectCourse={onSelectCourse}
                />
              </>
            )}
        </nav>
      </div>

      <div className="flex items-center gap-2">
        {pomodoroTimer.phase !== 'idle' && !pomodoroOpen && (
          <PomodoroHeaderBadge
            phase={pomodoroTimer.phase}
            running={pomodoroTimer.running}
            endsAt={pomodoroTimer.endsAt}
            remainingMs={pomodoroTimer.remainingMs}
            focusMinutes={pomodoroTimer.settings.focusMinutes}
            totalPhaseMs={pomodoroTimer.totalPhaseMs}
            phaseEnded={pomodoroTimer.phaseEnded}
            endedReason={pomodoroTimer.endedReason}
            pauseReason={pomodoroTimer.pauseReason}
            onOpen={onOpenPomodoro}
          />
        )}
        <PWAInstallButton />
        <UserProfileMenu
          googleUser={googleUser}
          isGuest={isGuest}
          cloudStatus={cloudStatus}
          cloudLastSyncedAt={cloudLastSyncedAt}
          cloudError={cloudError}
          isOnline={isOnline}
          isRestoringBackup={isRestoringBackup}
          settingsOpen={settingsOpen}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </header>
  );
});
