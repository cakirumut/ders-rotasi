import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  FolderSync,
  Loader2,
  LogOut,
  RefreshCw,
  User,
} from 'lucide-react';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import {
  DRIVE_FOLDER_NAME,
  formatSyncTimeTurkish,
  type DriveBackupSummary,
} from '../utils/googleDriveSync';
import { formatDurationTurkish } from '../utils/playlistParser';
import { GoogleSignInButton } from './GoogleSignInButton';

interface UserProfileStats {
  totalCourses: number;
  completedVideos: number;
  totalVideos: number;
  totalWatchedSeconds: number;
}

interface UserProfileMenuProps {
  googleUser: GoogleAccountProfile | null;
  driveAccessToken: string | null;
  driveAuthLoading: boolean;
  stats: UserProfileStats;
  driveBackup: DriveBackupSummary | null;
  driveChecking: boolean;
  driveSyncing: boolean;
  driveAutoSync: boolean;
  driveError: string | null;
  onDriveSignIn: (loginHintEmail?: string) => Promise<string | null>;
  onGoogleSignOut: () => Promise<void>;
  onRequestDriveSave: () => void;
  onRequestDriveRestore: () => void;
  onRefreshDriveStatus: () => void;
  onDisableDriveAutoSync: () => void;
}

export function UserProfileMenu({
  googleUser,
  driveAccessToken,
  driveAuthLoading,
  stats,
  driveBackup,
  driveChecking,
  driveSyncing,
  driveAutoSync,
  driveError,
  onDriveSignIn,
  onGoogleSignOut,
  onRequestDriveSave,
  onRequestDriveRestore,
  onRefreshDriveStatus,
  onDisableDriveAutoSync,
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

  const initial = googleUser
    ? (googleUser.displayName || googleUser.email || 'G').slice(0, 1).toUpperCase()
    : '';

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
        {googleUser ? (
          googleUser.photoURL ? (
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
          )
        ) : (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
            <User className="h-4 w-4" aria-hidden="true" />
          </span>
        )}

        <span className="hidden sm:block max-w-[140px] truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
          {googleUser ? googleUser.displayName : 'Profilim'}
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
              {googleUser ? (
                googleUser.photoURL ? (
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
                )
              ) : (
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  <User className="h-5 w-5" aria-hidden="true" />
                </span>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {googleUser ? googleUser.displayName : 'Yerel Çalışma Profili'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {googleUser ? googleUser.email : 'Verileriniz bu tarayıcıda saklanır'}
                </p>
                {googleUser && (
                  <p
                    className={`mt-1 text-[11px] font-medium ${
                      driveAccessToken
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {driveAccessToken
                      ? 'Google Drive senkronizasyonu aktif'
                      : 'Oturum hatırlandı · Drive erişimi tek tıkla açılabilir'}
                  </p>
                )}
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

          {/* Google Drive Folder Sync Section */}
          {googleUser && driveAccessToken && (
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <FolderSync className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <span>Google Drive ({DRIVE_FOLDER_NAME})</span>
                </div>
                <button
                  type="button"
                  disabled={driveChecking || driveSyncing}
                  onClick={onRefreshDriveStatus}
                  aria-label="Google Drive durumunu yenile"
                  title="Durumu kontrol et"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${driveChecking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                {driveChecking ? (
                  <p className="flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>Drive klasörü kontrol ediliyor...</span>
                  </p>
                ) : driveSyncing ? (
                  <p className="flex items-center gap-1.5 text-teal-700 dark:text-teal-400">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>Drive&apos;a kaydediliyor...</span>
                  </p>
                ) : driveBackup?.fileId ? (
                  <p className="font-mono tabular-nums">
                    Son eşitleme: {formatSyncTimeTurkish(driveBackup.modifiedTime)}
                    {driveBackup.remoteState
                      ? ` · ${driveBackup.remoteState.courses.length} liste`
                      : ''}
                  </p>
                ) : (
                  <p>Henüz Drive yedeği oluşturulmadı.</p>
                )}

                {driveAutoSync && (
                  <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Bu oturumda otomatik kayıt açık</span>
                    <button
                      type="button"
                      onClick={onDisableDriveAutoSync}
                      className="text-[11px] underline hover:text-emerald-800 dark:hover:text-emerald-300"
                    >
                      Durdur
                    </button>
                  </div>
                )}

                {driveError && (
                  <p role="alert" className="text-red-600 dark:text-red-400 leading-snug">
                    {driveError}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={driveChecking || driveSyncing}
                  onClick={() => {
                    setOpen(false);
                    onRequestDriveSave();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 dark:bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Drive&apos;a Kaydet</span>
                </button>
                <button
                  type="button"
                  disabled={driveChecking || driveSyncing || !driveBackup?.remoteState}
                  onClick={() => {
                    setOpen(false);
                    onRequestDriveRestore();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Drive&apos;dan Yükle</span>
                </button>
              </div>

              {driveBackup?.folderUrl && (
                <a
                  href={driveBackup.folderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  <span>{DRIVE_FOLDER_NAME} klasörünü Drive&apos;da aç</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          {/* Google Drive Account Actions */}
          <div className="p-3.5 space-y-2.5">
            {!googleUser ? (
              <>
                <GoogleSignInButton
                  compact
                  loading={driveAuthLoading}
                  label="Google Drive ile Bağlan"
                  onClick={() => {
                    void onDriveSignIn();
                  }}
                  className="w-full"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Çalışma verilerinizi Google Drive klasörünüzle kalıcı olarak senkronize etmek için bağlanın.
                </p>
              </>
            ) : (
              <>
                {!driveAccessToken && (
                  <button
                    type="button"
                    disabled={driveAuthLoading}
                    onClick={() => {
                      void onDriveSignIn(googleUser.email || undefined);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 dark:bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${driveAuthLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Drive Erişimini Aç</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void onGoogleSignOut();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-900/70 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition-colors whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Google Oturumunu Kapat</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
