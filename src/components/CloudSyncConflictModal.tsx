import React, { useEffect } from 'react';
import { Cloud, Laptop, Loader2, ShieldAlert } from 'lucide-react';
import type { StudyAppState } from '../types/study';
import { formatCloudTimeTurkish } from '../utils/firestoreSyncHelpers';

interface CloudSyncConflictModalProps {
  open: boolean;
  busy: boolean;
  cloudState: StudyAppState | null;
  cloudUpdatedAtIso: string | null;
  localState: StudyAppState;
  onUseCloud: () => void;
  onUseLocal: () => void;
}

function summarizeState(s: StudyAppState) {
  let totalVideos = 0;
  let completedVideos = 0;
  for (const c of s.courses) {
    totalVideos += c.videos.length;
    for (const v of c.videos) {
      if (v.completed) completedVideos += 1;
    }
  }
  return {
    courseCount: s.courses.length,
    totalVideos,
    completedVideos,
  };
}

export function CloudSyncConflictModal({
  open,
  busy,
  cloudState,
  cloudUpdatedAtIso,
  localState,
  onUseCloud,
  onUseLocal,
}: CloudSyncConflictModalProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open || !cloudState) return null;

  const cloudStats = summarizeState(cloudState);
  const localStats = summarizeState(localState);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-conflict-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start gap-3">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 shrink-0">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2
              id="cloud-conflict-title"
              className="font-display text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Bulut ve Cihaz Verisi Farklı
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Firebase hesabınızda kayıtlı çalışma verileri bulundu. Devam etmek için hangi kopyanın kullanılacağını seçin.
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Cloud Summary */}
            <div className="rounded-lg border border-teal-200 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-800 dark:text-teal-300">
                <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Bulut Verisi (Firebase)</span>
              </div>
              <dl className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Oynatma listesi</dt>
                  <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {cloudStats.courseCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Video / Tamamlanan</dt>
                  <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {cloudStats.completedVideos} / {cloudStats.totalVideos}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Son kayıt</dt>
                  <dd className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                    {formatCloudTimeTurkish(cloudUpdatedAtIso)}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Local Device Summary */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Laptop className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Bu Cihazdaki Veri</span>
              </div>
              <dl className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Oynatma listesi</dt>
                  <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {localStats.courseCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Video / Tamamlanan</dt>
                  <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {localStats.completedVideos} / {localStats.totalVideos}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Son kayıt</dt>
                  <dd className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                    {formatCloudTimeTurkish(localState.updatedAt)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Siz seçim yapana kadar hiçbir veriniz silinmez veya üzerine yazılmaz. Seçiminizden sonra değişiklikler otomatik olarak eşitlenir.
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onUseCloud}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 dark:bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Buluttaki Veriyi Kullan</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={onUseLocal}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bu Cihazdaki Veriyi Buluta Yaz</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
