import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  FileJson,
  Loader2,
  LogOut,
  RefreshCw,
  Upload,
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
  googleUser: GoogleAccountProfile;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudError: string | null;
  isOnline: boolean;
  isRestoringBackup?: boolean;
  onGoogleSignOut: () => Promise<void>;
  onSyncNow: () => void;
  onReloadFromCloud: () => void;
  onExportBackup: () => void;
  onSelectBackupFile: (file: File) => void | Promise<void>;
}

export const UserProfileMenu = memo(function UserProfileMenu({
  googleUser,
  cloudStatus,
  cloudLastSyncedAt,
  cloudError,
  isOnline,
  isRestoringBackup = false,
  onGoogleSignOut,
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

  const initial = (googleUser.displayName || googleUser.email || 'G').slice(0, 1).toUpperCase();
  const isProfileBusy =
    cloudStatus === 'loading' || cloudStatus === 'syncing' || isRestoringBackup;

  const busyLabel = isRestoringBackup
    ? 'JSON yedeği yükleniyor...'
    : cloudStatus === 'loading'
      ? 'Firebase verileri yükleniyor...'
      : cloudStatus === 'syncing'
        ? 'Değişiklikler Firebase’e yazılıyor...'
        : null;

  const renderStatusText = () => {
    if (!isOnline) {
      return 'Çevrimdışı · Bağlanınca otomatik eşitlenecek';
    }
    switch (cloudStatus) {
      case 'loading':
        return 'Firebase verileri yükleniyor...';
      case 'syncing':
        return 'Değişiklikler Firebase’e yazılıyor...';
      case 'pending':
        return 'Değişiklikler kaydedilmek üzere bekliyor...';
      case 'error':
        return 'Bulut eşitleme hatası';
      case 'synced':
        return `Son eşitleme: ${formatCloudTimeTurkish(cloudLastSyncedAt)}`;
      default:
        return 'Firebase veritabanı hazır';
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
        title={busyLabel ?? googleUser.displayName}
        data-testid="user-profile-trigger"
        className="inline-flex items-center gap-2.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover pl-1.5 pr-2.5 py-1.5 text-left hover:bg-surface-hover dark:hover:bg-line transition-colors"
      >
        {googleUser.photoURL ? (
          <img
            src={googleUser.photoURL}
            alt={googleUser.displayName}
            referrerPolicy="no-referrer"
            className="h-7 w-7 rounded-full object-cover shrink-0 bg-line"
          />
        ) : (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-on-primary shrink-0">
            {initial}
          </span>
        )}

        <span className="hidden sm:block max-w-[140px] truncate text-xs font-semibold text-ink">
          {googleUser.displayName}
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
          className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-line-strong dark:border-line bg-surface shadow-lg overflow-hidden z-50"
        >
          {/* Profile Identity Section */}
          <div className="p-4 border-b border-line">
            <div className="flex items-center gap-3">
              {googleUser.photoURL ? (
                <img
                  src={googleUser.photoURL}
                  alt={googleUser.displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0 bg-line"
                />
              ) : (
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary text-sm font-semibold text-on-primary shrink-0">
                  {initial}
                </span>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink truncate">
                  {googleUser.displayName}
                </p>
                <p className="text-xs text-ink-muted truncate">
                  {googleUser.email}
                </p>
                <p className="mt-1 text-[11px] font-medium text-success-ink dark:text-accent">
                  Firebase veritabanı aktif
                </p>
              </div>
            </div>
          </div>

          {/* Firebase Cloud Sync Section */}
          <div className="p-3.5 border-b border-line space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              {isOnline ? (
                <Cloud className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-warning-ink" aria-hidden="true" />
              )}
              <span>Firebase Veritabanı ve Eşitleme</span>
            </div>

            <div className="text-[11px] text-ink-muted space-y-1">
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${cloudStatus === 'loading' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{cloudStatus === 'loading' ? 'Alınıyor...' : 'Buluttan Yenile'}</span>
              </button>
            </div>
          </div>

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

            <p className="text-[11px] text-ink-muted leading-relaxed">
              İnternet veya bulut erişimi olmadığında verilerinizi tek bir JSON dosyasıyla saklayıp geri yükleyin.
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yedek Al</span>
              </button>

              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line disabled:opacity-50 transition-colors whitespace-nowrap"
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
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-2 text-xs font-medium text-ink-body hover:border-danger-line hover:bg-danger-soft hover:text-danger-ink transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Oturumu Kapat</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

