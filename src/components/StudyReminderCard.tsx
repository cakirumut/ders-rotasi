import React from 'react';
import { Bell, BellOff, BellRing, Send } from 'lucide-react';
import type { StudyReminderSettings } from '../types/study';
import type { NotificationPermissionState } from '../utils/studyReminder';

interface StudyReminderCardProps {
  settings: StudyReminderSettings;
  permissionStatus: NotificationPermissionState;
  onUpdateSettings: (next: StudyReminderSettings) => Promise<void> | void;
  onRequestPermission: () => Promise<void>;
  onSendTestNotification: () => Promise<void>;
}

export const StudyReminderCard = React.memo(function StudyReminderCard({
  settings,
  permissionStatus,
  onUpdateSettings,
  onRequestPermission,
  onSendTestNotification,
}: StudyReminderCardProps) {
  const isUnsupported = permissionStatus === 'unsupported';
  const isDenied = permissionStatus === 'denied';
  const isGranted = permissionStatus === 'granted';

  const handleToggle = () => {
    void onUpdateSettings({
      ...settings,
      enabled: !settings.enabled,
    });
  };

  return (
    <section
      aria-labelledby="study-reminder-heading"
      data-testid="study-reminder-card"
      className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-5 sm:p-6 flex flex-col gap-4"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {settings.enabled ? (
              <BellRing
                className="h-4 w-4 text-[#324E90] dark:text-[#CFD661] shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <Bell
                className="h-4 w-4 text-[#5A6B91] dark:text-[#96A9CA] shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0">
              <h2
                id="study-reminder-heading"
                className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]"
              >
                Çalışma Hatırlatması
              </h2>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] mt-0.5">
                Planlanan videolar kaldığında günlük PWA bildirimi gönderir.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.enabled}
            aria-label="Günlük çalışma hatırlatmasını aç veya kapat"
            disabled={isUnsupported}
            onClick={handleToggle}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${
              settings.enabled
                ? 'border-[#324E90] bg-[#324E90] dark:border-[#53A2C7] dark:bg-[#53A2C7]'
                : 'border-[#DCE0AC] bg-[#EFF2C8] dark:border-[#2A3F73] dark:bg-[#1A284C]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-[#0D1529] transition-transform ${
                settings.enabled ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Time Input */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E2E6B8] dark:border-[#243766]">
          <label
            htmlFor="reminder-time-input"
            className="text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB]"
          >
            Hatırlatma Saati
          </label>
          <input
            id="reminder-time-input"
            type="time"
            value={settings.time}
            disabled={isUnsupported}
            onChange={(e) => {
              if (e.target.value) {
                void onUpdateSettings({ ...settings, time: e.target.value });
              }
            }}
            className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none disabled:opacity-50"
          />
        </div>

        {/* Permission Status & Guidance */}
        <div className="text-xs leading-relaxed space-y-2">
          {isUnsupported ? (
            <p className="flex items-start gap-2 text-[#5A6B91] dark:text-[#96A9CA]">
              <BellOff className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Bu tarayıcı ortamında web bildirimleri desteklenmiyor.</span>
            </p>
          ) : isDenied ? (
            <p className="text-amber-700 dark:text-amber-400">
              Tarayıcı bildirim izni engellenmiş. Adres çubuğundaki site ayarlarından bildirimlere izin verebilirsiniz.
            </p>
          ) : isGranted ? (
            <p className="text-emerald-700 dark:text-emerald-400">
              Bildirim izni aktif · {settings.enabled ? `Her gün ${settings.time} sonrası kontrol edilir.` : 'Aktifleştirmek için anahtarı açın.'}
            </p>
          ) : (
            <p className="text-[#5A6B91] dark:text-[#96A9CA]">
              Bildirim alabilmek için tarayıcı izni gereklidir.
            </p>
          )}
          <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] pt-2 border-t border-[#E2E6B8] dark:border-[#243766]">
            Bugünkü tüm planlı videolar tamamlandığında gereksiz bildirim gönderilmez.
          </p>
        </div>
      </div>

      {/* Actions */}
      {!isUnsupported && !isDenied && (
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E6B8] dark:border-[#243766]">
          {!isGranted ? (
            <button
              type="button"
              onClick={() => void onRequestPermission()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bildirim İzni Ver</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onSendTestNotification()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] hover:bg-[#EFF2C8] dark:hover:bg-[#223361] px-3 py-2 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] transition-colors whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5 text-[#324E90] dark:text-[#53A2C7]" aria-hidden="true" />
              <span>Test Bildirimi Gönder</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
});
