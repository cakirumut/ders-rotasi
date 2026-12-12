import { memo } from 'react';
import { Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { POMODORO_SETTING_LIMITS, type PomodoroSettings } from '../../utils/pomodoro';

interface PomodoroSettingsAccordionProps {
  expanded: boolean;
  onToggleExpanded: () => void;
  settings: PomodoroSettings;
  onUpdateSettings: (patch: Partial<PomodoroSettings>) => void;
}

const SETTING_ROWS = [
  { key: 'focusMinutes' as const, label: 'Odak süresi', unit: 'dk', step: 5 },
  { key: 'shortBreakMinutes' as const, label: 'Kısa mola', unit: 'dk', step: 1 },
  { key: 'longBreakMinutes' as const, label: 'Uzun mola', unit: 'dk', step: 5 },
  { key: 'longBreakEvery' as const, label: 'Uzun mola sıklığı', unit: 'blok', step: 1 },
] as const;

export const PomodoroSettingsAccordion = memo(function PomodoroSettingsAccordion({
  expanded,
  onToggleExpanded,
  settings,
  onUpdateSettings,
}: PomodoroSettingsAccordionProps) {
  const stepSetting = (key: keyof typeof POMODORO_SETTING_LIMITS, delta: number) => {
    const currentVal = settings[key];
    onUpdateSettings({ [key]: currentVal + delta });
  };

  return (
    <section
      aria-label="Pomodoro süre ayarları"
      className="rounded-2xl border border-line bg-surface overflow-hidden"
    >
      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={expanded}
        className="min-h-[40px] w-full flex items-center justify-between gap-3 px-5 py-2.5 text-left hover:bg-surface-hover transition-colors"
      >
        <span className="inline-flex items-center gap-2.5 text-sm font-bold text-ink">
          <SlidersHorizontal className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>Süre Ayarları</span>
        </span>
        <span className="font-mono text-xs text-ink-muted tabular-nums">
          {settings.focusMinutes}/{settings.shortBreakMinutes}/{settings.longBreakMinutes} dk
        </span>
      </button>

      {expanded && (
        <div className="border-t border-line px-5 py-4 space-y-3">
          {SETTING_ROWS.map((item) => {
            const limits = POMODORO_SETTING_LIMITS[item.key];
            const value = settings[item.key];
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 py-1"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{item.label}</p>
                  <p className="text-xs text-ink-muted tabular-nums">
                    Aralık: {limits.min}–{limits.max} {item.unit}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-label={`${item.label} azalt`}
                    disabled={value <= limits.min}
                    onClick={() => stepSetting(item.key, -item.step)}
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <span className="min-w-[60px] text-center font-mono text-sm font-bold text-ink tabular-nums">
                    {value} {item.unit}
                  </span>

                  <button
                    type="button"
                    aria-label={`${item.label} artır`}
                    disabled={value >= limits.max}
                    onClick={() => stepSetting(item.key, item.step)}
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}

          <div className="pt-2 border-t border-line">
            <label className="flex items-start justify-between gap-3 py-1 cursor-pointer">
              <div className="min-w-0 space-y-0.5">
                <span className="block text-sm font-medium text-ink">
                  Video durunca sayacı duraklat
                </span>
                <span className="block text-xs text-ink-muted leading-relaxed">
                  Seçili video Çalışma Ortamında 5 sn durursa odak sayacı durur, oynatınca devam eder.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.pauseWithVideo}
                onChange={(e) => onUpdateSettings({ pauseWithVideo: e.target.checked })}
                className="mt-1 h-5 w-5 shrink-0 rounded border-line-strong text-primary accent-primary cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
});
