import React, { useEffect, useState } from 'react';
import { CloudDownload, CloudUpload, FolderSync, Loader2, X } from 'lucide-react';
import {
  DRIVE_FILE_NAME,
  DRIVE_FOLDER_NAME,
  formatSyncTimeTurkish,
} from '../utils/googleDriveSync';

interface DriveSyncConfirmModalProps {
  mode: 'save' | 'restore' | null;
  busy: boolean;
  hasExistingRemoteFile: boolean;
  remoteModifiedTime: string | null;
  localCourseCount: number;
  localVideoCount: number;
  localCategoryCount: number;
  remoteCourseCount: number;
  remoteVideoCount: number;
  initialAutoSync: boolean;
  onCancel: () => void;
  onConfirmSave: (enableAutoSync: boolean) => Promise<void>;
  onConfirmRestore: () => void;
}

export function DriveSyncConfirmModal({
  mode,
  busy,
  hasExistingRemoteFile,
  remoteModifiedTime,
  localCourseCount,
  localVideoCount,
  localCategoryCount,
  remoteCourseCount,
  remoteVideoCount,
  initialAutoSync,
  onCancel,
  onConfirmSave,
  onConfirmRestore,
}: DriveSyncConfirmModalProps) {
  const [enableAutoSync, setEnableAutoSync] = useState<boolean>(initialAutoSync);

  useEffect(() => {
    if (mode === 'save') {
      setEnableAutoSync(initialAutoSync);
    }
  }, [mode, initialAutoSync]);

  if (!mode) return null;

  const isSave = mode === 'save';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-sync-confirm-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300">
              {isSave ? (
                <CloudUpload className="h-4 w-4" aria-hidden="true" />
              ) : (
                <CloudDownload className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <h2
              id="drive-sync-confirm-title"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {isSave ? "Google Drive'a Kaydet" : "Google Drive'dan Yükle"}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Pencereyi kapat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isSave ? (
            <>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {hasExistingRemoteFile ? (
                  <>
                    Google Drive hesabınızdaki{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {DRIVE_FOLDER_NAME} / {DRIVE_FILE_NAME}
                    </strong>{' '}
                    dosyası mevcut çalışma verilerinizle güncellenecek.
                  </>
                ) : (
                  <>
                    Google Drive hesabınızda{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {DRIVE_FOLDER_NAME}
                    </strong>{' '}
                    klasörü ve içinde{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {DRIVE_FILE_NAME}
                    </strong>{' '}
                    dosyası oluşturulacak.
                  </>
                )}
              </p>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Kaydedilecek oynatma listesi</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {localCourseCount} liste · {localVideoCount} video
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Kategoriler, notlar ve ilerleme</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {localCategoryCount} kategori
                  </span>
                </div>
                {hasExistingRemoteFile && remoteModifiedTime && (
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span>Drive&apos;daki önceki kayıt</span>
                    <span className="font-mono tabular-nums">
                      {formatSyncTimeTurkish(remoteModifiedTime)}
                    </span>
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                <input
                  type="checkbox"
                  checked={enableAutoSync}
                  onChange={(e) => setEnableAutoSync(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-teal-600"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Bu oturumda otomatik senkronizasyonu aç
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    İlerleme, not ve liste değişiklikleriniz {DRIVE_FOLDER_NAME} klasörüne otomatik kaydedilir.
                  </span>
                </span>
              </label>
            </>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Google Drive&apos;daki{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {DRIVE_FOLDER_NAME} / {DRIVE_FILE_NAME}
                </strong>{' '}
                yedeği yüklenecek ve bu tarayıcıdaki mevcut listelerin yerini alacak.
              </p>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Drive yedeği içeriği</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {remoteCourseCount} liste · {remoteVideoCount} video
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                  <span>Son güncelleme</span>
                  <span className="font-mono tabular-nums">
                    {formatSyncTimeTurkish(remoteModifiedTime)}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (isSave) {
                void onConfirmSave(enableAutoSync);
              } else {
                onConfirmRestore();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors"
          >
            {busy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>İşleniyor...</span>
              </>
            ) : isSave ? (
              <>
                <FolderSync className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Onayla ve Kaydet</span>
              </>
            ) : (
              <>
                <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Onayla ve Yükle</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
