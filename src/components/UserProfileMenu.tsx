import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  FileJson,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Upload,
  UserRound,
} from 'lucide-react';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import { formatCloudTimeTurkish } from '../utils/firestoreSyncHelpers';

export type CloudSyncStatus =
  | 'idle'
  | 'loading'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'offline'
  | 'error';

interface UserProfileMenuProps {
  googleUser: GoogleAccountProfile | null;
  isGuest?: boolean;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudError: string | null;
  isOnline: boolean;
  isRestoringBackup?: boolean;
  onGoogleSignOut: () => Promise<void> | void;
  onEnterGoogleAuth?: () => void;
  onResetGuestData?: () => void;
  onSyncNow: () => void;
  onReloadFromCloud: () => void;
  onExportBackup: () => void;
  onSelectBackupFile: (file: File) => void | Promise<void>;
}

export const UserProfileMenu = memo(function UserProfileMenu({
  googleUser,
  isGuest = false,
  cloudStatus,
  cloudLastSyncedAt,
  cloudError,
  isOnline,
  isRestoringBackup = false,
  onGoogleSignOut,
  onEnterGoogleAuth,
  onResetGuestData,
  onSyncNow,
  onReloadFromCloud,
  onExportBackup,
  onSelectBackupFile,
}: UserProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const displayName = isGuest || !googleUser ? 'Misafir Modu' : googleUser.displayName;
  const emailLabel =
    isGuest || !googleUser ? 'Yerel test alanı · Bulut kapalı' : googleUser.email;
  const photoURL = isGuest || !googleUser ? null : googleUser.photoURL;
  const initial = (displayName || emailLabel || 'M').slice(0, 1).toUpperCase();
  const isProfileBusy =
    (!isGuest && (cloudStatus === 'loading' || cloudStatus === 'syncing')) ||
    isRestoringBackup;

  const busyLabel = isRestoringBackup
    ? 'JSON yedeği yükleniyor...'
    : cloudStatus === 'loading'
      ? 'Veriler yükleniyor...'
      : cloudStatus === 'syncing'
        ? 'Kaydediliyor...'
        : null;

  const renderStatusText = () => {
    if (!isOnline) {
      return 'Çevrimdışısın; bağlantı gelince eşitlenecek';
    }
    switch (cloudStatus) {
      case 'loading':
        return 'Veriler yükleniyor...';
      case 'syncing':
        return 'Kaydediliyor...';
      case 'pending':
        return 'Kaydedilmeyi bekliyor...';
      case 'error':
        return 'Eşitleme hatası';
      case 'synced':
        return `Son eşitleme: ${formatCloudTimeTurkish(cloudLastSyncedAt)}`;
      default:
        return 'Hazır';
    }
  };

  const handleBackupFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void onSelectBackupFile(file);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-busy={isProfileBusy}
        aria-label={
          busyLabel
            ? `Kullanıcı profili menüsünü aç (${busyLabel})`
            : 'Kullanıcı profili menüsünü aç'
        }
        title={busyLabel ?? displayName}
        data-testid="user-profile-trigger"
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover pl-1.5 pr-2.5 py-1 text-left hover:bg-surface-hover dark:hover:bg-line transition-colors"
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

        <span className="hidden sm:block max-w-[140px] truncate text-xs font-semibold text-ink">
          {displayName}
        </span>

        {isProfileBusy && (
          <Loader2
            data-testid="profile-loading-indicator"
            className="h-3.5 w-3.5 animate-spin text-primary shrink-0"
            aria-hidden="true"
          />
        )}

        <ChevronDown
          className={`h-3.5 w-3.5 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Kullanıcı Profili"
          data-testid="user-profile-popover"
          className="absolute right-0 mt-2 w-[min(22rem,92vw)] rounded-xl border border-line-strong dark:border-line bg-surface shadow-lg overflow-hidden z-50"
        >
          {/* Profile Identity Section */}
          <div className="p-4 border-b border-line">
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
                <p className="text-sm font-semibold text-ink truncate">
                  {displayName}
                </p>
                <p className="text-xs text-ink-muted truncate">
                  {emailLabel}
                </p>
                <p
                  className={`mt-1 text-xs font-medium ${
                    isGuest
                      ? 'text-primary dark:text-accent'
                      : 'text-success-ink dark:text-accent'
                  }`}
                >
                  {isGuest ? 'Tarayıcıda yerel saklanır' : 'Bulut eşitleme aktif'}
                </p>
              </div>
            </div>
          </div>

          {/* Cloud Sync Section OR Guest Workspace Controls */}
          {isGuest ? (
            <div className="p-3.5 border-b border-line space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <CloudOff className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Misafir Çalışma Alanı</span>
              </div>

              <p className="text-xs text-ink-muted leading-relaxed">
                Değişikliklerin yalnızca bu tarayıcıda tutulur. Verilerini kalıcı olarak saklamak için Google hesabınla giriş yapabilirsin.
              </p>

              <div className="grid grid-cols-1 gap-2">
                {onEnterGoogleAuth && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onEnterGoogleAuth();
                    }}
                    className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Google ile Giriş Yap</span>
                  </button>
                )}
                {onResetGuestData && (
                  <button
                    type="button"
                    data-testid="guest-reset-data-btn"
                    onClick={() => {
                      setOpen(false);
                      onResetGuestData();
                    }}
                    className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Örnek Verileri Sıfırla</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="p-3.5 border-b border-line space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                {isOnline ? (
                  <Cloud className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-warning-ink" aria-hidden="true" />
                )}
                <span>Bulut ve Eşitleme</span>
              </div>

              <div className="text-xs text-ink-muted space-y-1">
                <p className="flex items-center gap-1.5 font-mono tabular-nums">
                  {(cloudStatus === 'loading' || cloudStatus === 'syncing') && (
                    <Loader2 className="h-3 w-3 animate-spin text-primary shrink-0" aria-hidden="true" />
                  )}
                  <span>{renderStatusText()}</span>
                </p>

                {cloudError && (
                  <p role="alert" className="text-danger-ink leading-snug">
                    {cloudError}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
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
            </div>
          )}

          {/* Local JSON Backup & Restore Section */}
          <div className="p-3.5 border-b border-line space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <FileJson className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Yerel Yedek (JSON)</span>
              </div>
              {isRestoringBackup && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-primary shrink-0"
                  aria-hidden="true"
                />
              )}
            </div>

            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              İnternet veya bulut erişimi olmadığında verilerini tek bir JSON dosyasıyla saklayıp geri yükle.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileChange}
              aria-label="JSON yedek dosyası seç"
              className="sr-only"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={onExportBackup}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yedek Al</span>
              </button>

              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => fileInputRef.current?.click()}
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
          </div>

          {/* Sign Out Action */}
          <div className="p-3.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void onGoogleSignOut();
              }}
              className="flex min-h-[36px] w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-1.5 text-xs font-medium text-ink-body hover:border-danger-line hover:bg-danger-soft hover:text-danger-ink transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isGuest ? 'Misafir Modundan Çık' : 'Oturumu Kapat'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

