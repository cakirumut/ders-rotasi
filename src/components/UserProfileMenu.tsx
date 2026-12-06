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
        className="inline-flex items-center gap-2.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] pl-1.5 pr-2.5 py-1.5 text-left hover:bg-[#F4F6D2] dark:hover:bg-[#223361] transition-colors"
      >
        {googleUser.photoURL ? (
          <img
            src={googleUser.photoURL}
            alt={googleUser.displayName}
            referrerPolicy="no-referrer"
            className="h-7 w-7 rounded-full object-cover shrink-0 bg-[#E2E6B8] dark:bg-[#243766]"
          />
        ) : (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#324E90] dark:bg-[#53A2C7] text-xs font-semibold text-[#FBFDD8] dark:text-[#0D1529] shrink-0">
            {initial}
          </span>
        )}

        <span className="hidden sm:block max-w-[140px] truncate text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
          {googleUser.displayName}
        </span>

        {isProfileBusy && (
          <Loader2
            data-testid="profile-loading-indicator"
            className="h-3.5 w-3.5 animate-spin text-[#324E90] dark:text-[#53A2C7] shrink-0"
            aria-hidden="true"
          />
        )}

        <ChevronDown
          className={`h-3.5 w-3.5 text-[#5A6B91] dark:text-[#96A9CA] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Kullanıcı Profili"
          data-testid="user-profile-popover"
          className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] shadow-lg overflow-hidden z-50"
        >
          {/* Profile Identity Section */}
          <div className="p-4 border-b border-[#E2E6B8] dark:border-[#243766]">
            <div className="flex items-center gap-3">
              {googleUser.photoURL ? (
                <img
                  src={googleUser.photoURL}
                  alt={googleUser.displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0 bg-[#E2E6B8] dark:bg-[#243766]"
                />
              ) : (
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#324E90] dark:bg-[#53A2C7] text-sm font-semibold text-[#FBFDD8] dark:text-[#0D1529] shrink-0">
                  {initial}
                </span>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#162342] dark:text-[#FBFDD8] truncate">
                  {googleUser.displayName}
                </p>
                <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] truncate">
                  {googleUser.email}
                </p>
                <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-[#CFD661]">
                  Firebase veritabanı aktif
                </p>
              </div>
            </div>
          </div>

          {/* Firebase Cloud Sync Section */}
          <div className="p-3.5 border-b border-[#E2E6B8] dark:border-[#243766] space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
              {isOnline ? (
                <Cloud className="h-3.5 w-3.5 text-[#324E90] dark:text-[#53A2C7]" aria-hidden="true" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              )}
              <span>Firebase Veritabanı ve Eşitleme</span>
            </div>

            <div className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] space-y-1">
              <p className="flex items-center gap-1.5 font-mono tabular-nums">
                {(cloudStatus === 'loading' || cloudStatus === 'syncing') && (
                  <Loader2 className="h-3 w-3 animate-spin text-[#324E90] dark:text-[#53A2C7] shrink-0" aria-hidden="true" />
                )}
                <span>{renderStatusText()}</span>
              </p>

              {cloudError && (
                <p role="alert" className="text-red-600 dark:text-red-400 leading-snug">
                  {cloudError}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cloudStatus === 'loading' || cloudStatus === 'syncing'}
                onClick={onSyncNow}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#324E90] dark:bg-[#53A2C7] px-2.5 py-1.5 text-xs font-semibold text-[#FBFDD8] dark:text-[#0D1529] hover:bg-[#273E75] dark:hover:bg-[#66B2D5] disabled:opacity-50 transition-colors whitespace-nowrap"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1.5 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] disabled:opacity-50 transition-colors whitespace-nowrap"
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
          <div className="p-3.5 border-b border-[#E2E6B8] dark:border-[#243766] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
                <FileJson className="h-3.5 w-3.5 text-[#324E90] dark:text-[#53A2C7]" aria-hidden="true" />
                <span>Yerel Yedek (JSON)</span>
              </div>
              {isRestoringBackup && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[#324E90] dark:text-[#53A2C7] shrink-0"
                  aria-hidden="true"
                />
              )}
            </div>

            <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] leading-relaxed">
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1.5 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yedek Al</span>
              </button>

              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1.5 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] disabled:opacity-50 transition-colors whitespace-nowrap"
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
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3.5 py-2 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900/70 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition-colors whitespace-nowrap"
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

