import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import { formatCloudTimeTurkish } from '../utils/firestoreSyncHelpers';
import { formatDurationTurkish } from '../utils/playlistParser';

interface UserProfileStats {
  totalCourses: number;
  completedVideos: number;
  totalVideos: number;
  totalWatchedSeconds: number;
}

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
  stats: UserProfileStats;
  cloudStatus: CloudSyncStatus;
  cloudLastSyncedAt: string | null;
  cloudError: string | null;
  isOnline: boolean;
  onGoogleSignOut: () => Promise<void>;
  onSyncNow: () => void;
  onReloadFromCloud: () => void;
}

export const UserProfileMenu = memo(function UserProfileMenu({
  googleUser,
  stats,
  cloudStatus,
  cloudLastSyncedAt,
  cloudError,
  isOnline,
  onGoogleSignOut,
  onSyncNow,
  onReloadFromCloud,
}: UserProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Kullanıcı profili menüsünü aç"
        className="inline-flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-1.5 pr-2.5 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
      >
        {googleUser.photoURL ? (
          <img
            src={googleUser.photoURL}
            alt={googleUser.displayName}
            referrerPolicy="no-referrer"
            className="h-7 w-7 rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
          />
        ) : (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 text-xs font-semibold text-white shrink-0">
            {initial}
          </span>
        )}

        <span className="hidden sm:block max-w-[140px] truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
          {googleUser.displayName}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Kullanıcı Profili"
          className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-lg overflow-hidden z-50"
        >
          {/* Profile Identity Section */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              {googleUser.photoURL ? (
                <img
                  src={googleUser.photoURL}
                  alt={googleUser.displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                />
              ) : (
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-teal-700 text-sm font-semibold text-white shrink-0">
                  {initial}
                </span>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {googleUser.displayName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {googleUser.email}
                </p>
                <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  Firebase veritabanı aktif
                </p>
              </div>
            </div>
          </div>

          {/* Study Progress Overview */}
          <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40">
            <div className="px-3 py-2.5 text-center">
              <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {stats.totalCourses}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Liste</p>
            </div>
            <div className="px-3 py-2.5 text-center">
              <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {stats.completedVideos}/{stats.totalVideos}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Tamamlanan</p>
            </div>
            <div className="px-3 py-2.5 text-center">
              <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 truncate">
                {stats.totalWatchedSeconds > 0
                  ? formatDurationTurkish(stats.totalWatchedSeconds)
                  : '0 dk'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">İzlenen</p>
            </div>
          </div>

          {/* Firebase Cloud Sync Section */}
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              {isOnline ? (
                <Cloud className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              )}
              <span>Firebase Veritabanı</span>
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
              <p className="flex items-center gap-1.5 font-mono tabular-nums">
                {(cloudStatus === 'loading' || cloudStatus === 'syncing') && (
                  <Loader2 className="h-3 w-3 animate-spin text-teal-600 shrink-0" aria-hidden="true" />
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 dark:bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 disabled:opacity-50 transition-colors whitespace-nowrap"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${cloudStatus === 'loading' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{cloudStatus === 'loading' ? 'Alınıyor...' : 'Buluttan Yenile'}</span>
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
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900/70 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition-colors whitespace-nowrap"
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
