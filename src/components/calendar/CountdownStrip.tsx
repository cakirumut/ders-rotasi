import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarSearch,
  Clock,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { ExamTarget } from '../../types/study';
import {
  EXAM_TARGET_PRESETS,
  MAX_EXAM_TARGETS,
  computeCountdownParts,
  createCustomExamTargetId,
  formatTargetRemainingSummaryTurkish,
  padCountdownValue,
  resolveExamTargetSession,
  resolveExamTargets,
  sanitizeExamTarget,
  type ExamTargetPreset,
} from '../../utils/agsCountdown';
import { addDaysIso } from '../../utils/scheduler';
import { useTodayIso } from '../../hooks/useTodayIso';

interface CountdownStripProps {
  examTargets?: ExamTarget[];
  onUpdateExamTargets: (targets: ExamTarget[]) => void;
  onJumpToDate: (dateIso: string) => void;
}

const DIAL_RADIUS = 32;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

const MiniCountdownDial = React.memo(function MiniCountdownDial({
  value,
  label,
  ratio,
  strokeClass,
}: {
  value: string;
  label: string;
  ratio: number;
  strokeClass: string;
}) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = DIAL_CIRCUMFERENCE * (1 - clamped);
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-[76px] w-[76px]">
        <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle
            cx="38"
            cy="38"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="5"
            className="stroke-line"
          />
          <circle
            cx="38"
            cy="38"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={DIAL_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-lg font-bold tracking-tight text-ink tabular-nums leading-none">
            {value}
          </span>
          <span className="mt-1 text-[10px] font-medium text-ink-muted">{label}</span>
        </div>
      </div>
    </div>
  );
});

export const CountdownStrip = React.memo(function CountdownStrip({
  examTargets,
  onUpdateExamTargets,
  onJumpToDate,
}: CountdownStripProps) {
  const todayIso = useTodayIso();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const targets = useMemo(() => resolveExamTargets(examTargets), [examTargets]);
  const [selectedTargetId, setSelectedTargetId] = useState<string>(() => targets[0]?.id ?? '');

  // Inline add/edit target form state
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formTime, setFormTime] = useState('10:00');
  const [formPresetKey, setFormPresetKey] = useState<'ags-2027' | undefined>(undefined);
  const [formStartDate, setFormStartDate] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!targets.some((t) => t.id === selectedTargetId)) {
      setSelectedTargetId(targets[0]?.id ?? '');
    }
  }, [targets, selectedTargetId]);

  const activeTarget = useMemo(
    () => targets.find((t) => t.id === selectedTargetId) ?? targets[0],
    [targets, selectedTargetId]
  );

  const resolved = useMemo(() => resolveExamTargetSession(activeTarget), [activeTarget]);
  const parts = useMemo(
    () =>
      computeCountdownParts(
        resolved.session.targetIso,
        nowMs,
        resolved.session.cycleStartIso
      ),
    [resolved.session.targetIso, resolved.session.cycleStartIso, nowMs]
  );

  const openCreateForm = () => {
    setFormTitle('');
    setFormSubtitle('');
    setFormDate(addDaysIso(todayIso, 30));
    setFormTime('10:00');
    setFormPresetKey(undefined);
    setFormStartDate(undefined);
    setFormError(null);
    setEditingId(null);
    setEditorMode('create');
  };

  const openEditForm = (target: ExamTarget) => {
    setFormTitle(target.title);
    setFormSubtitle(target.subtitle ?? '');
    setFormDate(target.targetDate);
    setFormTime(target.targetTime ?? '10:00');
    setFormPresetKey(target.presetKey);
    setFormStartDate(target.startDate);
    setFormError(null);
    setEditingId(target.id);
    setEditorMode('edit');
  };

  const applyPreset = (preset: ExamTargetPreset) => {
    setFormTitle(preset.title);
    setFormSubtitle(preset.subtitle);
    setFormDate(preset.fixedDate ?? addDaysIso(todayIso, preset.suggestedOffsetDays));
    setFormTime(preset.defaultTime);
    setFormPresetKey(preset.presetKey);
    setFormStartDate(preset.fixedStartDate);
    setFormError(null);
  };

  const handleSaveTarget = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = formTitle.trim();
    if (!trimmedTitle) {
      setFormError('Lütfen bir hedef adı gir.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
      setFormError('Geçerli bir hedef tarihi seç.');
      return;
    }

    const id =
      editorMode === 'edit' && editingId
        ? editingId
        : createCustomExamTargetId(targets.map((t) => t.id));

    const candidate = sanitizeExamTarget(
      {
        id,
        title: trimmedTitle,
        subtitle: formSubtitle.trim() || undefined,
        targetDate: formDate,
        targetTime: /^\d{2}:\d{2}$/.test(formTime) ? formTime : '10:00',
        startDate: formStartDate,
        presetKey: formPresetKey,
      },
      targets.length
    );

    if (!candidate) {
      setFormError('Hedef bilgileri doğrulanamadı.');
      return;
    }

    const next =
      editorMode === 'edit' && editingId
        ? targets.map((t) => (t.id === editingId ? candidate : t))
        : [...targets, candidate].slice(0, MAX_EXAM_TARGETS);

    onUpdateExamTargets(next);
    setSelectedTargetId(candidate.id);
    setEditorMode('closed');
    setEditingId(null);
  };

  const handleDeleteTarget = (id: string) => {
    if (targets.length <= 1) return;
    const next = targets.filter((t) => t.id !== id);
    onUpdateExamTargets(next);
    setConfirmDeleteId(null);
    if (selectedTargetId === id && next[0]) {
      setSelectedTargetId(next[0].id);
    }
  };

  const remainingSummary = formatTargetRemainingSummaryTurkish(activeTarget.title, parts);

  return (
    <section
      aria-label="Sınav ve hedef geri sayaçları"
      data-testid="calendar-countdown-strip"
      className="rounded-xl border border-line bg-surface p-4 sm:p-5 space-y-4"
    >
      {/* Top tab strip for targets + Add Target button */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
        <div
          role="tablist"
          aria-label="Geri sayım hedefleri"
          className="flex flex-wrap items-center gap-1.5"
        >
          {targets.map((target) => {
            const active = target.id === activeTarget.id;
            return (
              <button
                key={target.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`countdown-tab-${target.id}`}
                onClick={() => {
                  setSelectedTargetId(target.id);
                  setConfirmDeleteId(null);
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                    : 'border-line bg-page/50 text-ink-body hover:border-line-strong hover:text-ink'
                }`}
              >
                {target.title}
              </button>
            );
          })}
        </div>

        {targets.length < MAX_EXAM_TARGETS && (
          <button
            type="button"
            onClick={editorMode === 'create' ? () => setEditorMode('closed') : openCreateForm}
            data-testid="countdown-add-btn"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sayaç Ekle</span>
          </button>
        )}
      </div>

      {/* Active Countdown Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-ink leading-snug">
              {activeTarget.title}
            </h2>
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              {resolved.session.dateLabel} · {resolved.session.dayTimeLabel}
            </span>
          </div>

          {activeTarget.subtitle && (
            <p className="text-xs text-ink-muted leading-relaxed">{activeTarget.subtitle}</p>
          )}

          <p className="text-xs sm:text-sm font-medium text-ink-body">{remainingSummary}</p>

          {/* Compact actions */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onJumpToDate(activeTarget.targetDate)}
              data-testid="countdown-jump-to-calendar-btn"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-page/60 dark:bg-page px-2.5 py-1 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
            >
              <CalendarSearch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Takvimde Göster</span>
            </button>

            <button
              type="button"
              onClick={() => openEditForm(activeTarget)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-body hover:text-ink hover:border-line-strong transition-colors whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Düzenle</span>
            </button>

            {targets.length > 1 &&
              (confirmDeleteId === activeTarget.id ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-danger-line bg-danger-soft px-2.5 py-1 text-xs">
                  <span className="text-danger-ink font-medium">Silinsin mi?</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteTarget(activeTarget.id)}
                    className="rounded bg-danger px-2 py-0.5 font-semibold text-white hover:bg-danger-hover"
                  >
                    Evet
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="rounded px-1.5 py-0.5 text-ink-muted hover:text-ink"
                  >
                    İptal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(activeTarget.id)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-muted hover:text-danger-ink transition-colors whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sil</span>
                </button>
              ))}
          </div>
        </div>

        {/* 4 Circular Dials */}
        <div className="grid grid-cols-4 gap-2 sm:gap-3 shrink-0 self-start lg:self-center">
          <MiniCountdownDial
            value={padCountdownValue(parts.days, parts.days >= 100 ? 3 : 2)}
            label="Gün"
            ratio={Math.min(1, parts.days / Math.max(30, resolved.daysDialMax))}
            strokeClass="stroke-primary"
          />
          <MiniCountdownDial
            value={padCountdownValue(parts.hours)}
            label="Saat"
            ratio={parts.hours / 24}
            strokeClass="stroke-brand-sky dark:stroke-accent"
          />
          <MiniCountdownDial
            value={padCountdownValue(parts.minutes)}
            label="Dakika"
            ratio={parts.minutes / 60}
            strokeClass="stroke-primary/80"
          />
          <MiniCountdownDial
            value={padCountdownValue(parts.seconds)}
            label="Saniye"
            ratio={parts.seconds / 60}
            strokeClass="stroke-accent"
          />
        </div>
      </div>

      {/* Inline Add/Edit Countdown Form (NO POPUP) */}
      {editorMode !== 'closed' && (
        <form
          onSubmit={handleSaveTarget}
          data-testid="countdown-editor-form"
          className="pt-4 border-t border-line space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <Target className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
              <span>
                {editorMode === 'edit' ? 'Geri Sayımı Düzenle' : 'Yeni Geri Sayım Hedefi'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setEditorMode('closed')}
              aria-label="Formu kapat"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {editorMode === 'create' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-ink-muted mr-1">Şablon:</span>
              {EXAM_TARGET_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-md border border-line bg-page/50 px-2.5 py-1 text-[11px] font-medium text-ink-body hover:border-primary hover:text-primary transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5 space-y-1">
              <label htmlFor="cd-title" className="block text-[11px] font-semibold text-ink">
                Hedef Adı
              </label>
              <input
                id="cd-title"
                data-testid="countdown-title-input"
                type="text"
                maxLength={80}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Örn: KPSS Lisans, Final Haftası"
                className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3 py-2 text-xs text-ink focus:outline-none focus:border-primary"
              />
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label htmlFor="cd-date" className="block text-[11px] font-semibold text-ink">
                Tarih
              </label>
              <input
                id="cd-date"
                data-testid="countdown-date-input"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3 py-2 font-mono text-xs text-ink focus:outline-none focus:border-primary"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="cd-time" className="block text-[11px] font-semibold text-ink">
                Saat
              </label>
              <div className="relative">
                <input
                  id="cd-time"
                  type="time"
                  value={formTime}
                  onChange={(e) => setFormTime(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-2.5 py-2 font-mono text-xs text-ink focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                data-testid="countdown-save-btn"
                className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
              >
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Kaydet</span>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="cd-subtitle" className="block text-[11px] font-semibold text-ink">
              Açıklama
            </label>
            <input
              id="cd-subtitle"
              type="text"
              maxLength={140}
              value={formSubtitle}
              onChange={(e) => setFormSubtitle(e.target.value)}
              placeholder="Kısa not veya sınav açıklaması"
              className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3 py-2 text-xs text-ink focus:outline-none focus:border-primary"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {formError}
            </p>
          )}
        </form>
      )}
    </section>
  );
});
