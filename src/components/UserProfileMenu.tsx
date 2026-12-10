import { memo, useMemo } from 'react';
import { Cloud, CloudOff, Loader2, UserRound } from 'lucide-react';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import {
  getCloudStatusIndicator,
  type CloudSyncStatus,
  type SettingsSectionId,
} from '../utils/settingsDrawer';

export type { CloudSyncStatus };

interface UserProfileMenuProps {
  googleUser: GoogleAccountProfile | null;
  isGuest?: boolean;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudError: string | null;
  isOnline: boolean;
  isRestoringBackup?: boolean;
  settingsOpen?: boolean;
  onOpenSettings: (section: SettingsSectionId, opener?: HTMLElement | null) => void;
}

export const UserProfileMenu = memo(function UserProfileMenu({
  googleUser,
  isGuest = false,
  cloudStatus,
  cloudLastSyncedAt,
  cloudError,
  isOnline,
  isRestoringBackup = false,
  settingsOpen = false,
  onOpenSettings,
}: UserProfileMenuProps) {
  const displayName = isGuest || !googleUser ? 'Misafir Modu' : googleUser.displayName;
  const photoURL = isGuest || !googleUser ? null : googleUser.photoURL;
  const initial = (displayName || googleUser?.email || 'M').slice(0, 1).toUpperCase();

  const isBusy =
    (!isGuest && (cloudStatus === 'loading' || cloudStatus === 'syncing')) ||
    isRestoringBackup;

  const indicator = useMemo(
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

  const dotClass =
    indicator.tone === 'green'
      ? 'bg-success'
      : indicator.tone === 'red'
        ? 'bg-danger'
        : 'bg-warning';

  return (
    <div className="flex items-center gap-2 shrink-0">
      {/* Top-bar Cloud Status Dot Button -> Opens Settings at Sync section */}
      <button
        type="button"
        onClick={(e) => onOpenSettings('sync', e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={settingsOpen}
        aria-label={indicator.ariaLabel}
        title={indicator.detailText}
        data-testid="topbar-cloud-status-btn"
        data-cloud-tone={indicator.tone}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 text-xs font-medium text-ink-body hover:bg-surface-hover dark:hover:bg-line hover:text-ink transition-colors whitespace-nowrap shrink-0"
      >
        <span className="relative inline-flex items-center justify-center shrink-0">
          {isBusy ? (
            <Loader2
              data-testid="profile-loading-indicator"
              className="h-3.5 w-3.5 animate-spin text-primary"
              aria-hidden="true"
            />
          ) : isGuest || !isOnline ? (
            <CloudOff className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
          ) : (
            <Cloud className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
          )}
        </span>
        <span
          data-testid="topbar-cloud-status-dot"
          aria-hidden="true"
          className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${dotClass}`}
        />
        <span className="hidden md:inline text-xs font-medium text-ink-body">
          {indicator.shortLabel}
        </span>
      </button>

      {/* Compact Profile Trigger -> Opens Settings at Account section */}
      <button
        type="button"
        onClick={(e) => onOpenSettings('account', e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={settingsOpen}
        aria-label="Hesap ve ayarlar panelini aç"
        title={displayName}
        data-testid="user-profile-trigger"
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover pl-1.5 pr-2.5 py-1 text-left hover:bg-surface-hover dark:hover:bg-line transition-colors shrink-0"
      >
        {photoURL ? (
          <img
            src={photoURL}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="h-7 w-7 rounded-full object-cover shrink-0 bg-line"
          />
        ) : (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-on-primary shrink-0">
            {isGuest ? <UserRound className="h-4 w-4" aria-hidden="true" /> : initial}
          </span>
        )}

        <span className="hidden sm:block max-w-[130px] truncate text-xs font-semibold text-ink">
          {displayName}
        </span>
      </button>
    </div>
  );
});
