import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { CoursePlaylist, ExamTarget } from '../types/study';
import {
  AGS_2027_MILESTONES,
  AGS_EXAM_DATE_ISO,
  DEFAULT_AGS_EXAM_TARGET,
  EXAM_TARGET_PRESETS,
  MAX_EXAM_TARGETS,
  buildAgsCourseReadinessSummary,
  computeCountdownParts,
  createCustomExamTargetId,
  formatRemainingSummaryTurkish,
  formatTargetRemainingSummaryTurkish,
  getMilestoneCountdownInfo,
  padCountdownValue,
  resolveExamTargetSession,
  resolveExamTargets,
  sanitizeExamTarget,
  type ExamTargetPreset,
} from '../utils/agsCountdown';
import { formatDurationTurkish } from '../utils/playlistParser';
import { addDaysIso, formatTurkishShortDate } from '../utils/scheduler';
import { useTodayIso } from '../hooks/useTodayIso';

interface AgsCounterViewProps {
  open: boolean;
  onClose: () => void;
  courses: CoursePlaylist[];
  examTargets?: ExamTarget[];
  onUpdateExamTargets: (targets: ExamTarget[]) => void;
  onSelectCourseView: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio',
    videoId?: string
  ) => void;
  onOpenAddPlaylist?: () => void;
}

interface CountdownDialProps {
  value: string;
  label: string;
  ratio: number;
  strokeClass: string;
}

const DIAL_RADIUS = 44;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

const CountdownDial = memo(function CountdownDial({
  value,
  label,
  ratio,
  strokeClass,
}: CountdownDialProps) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = DIAL_CIRCUMFERENCE * (1 - clamped);

  return (
    <div className="flex flex-col items-center justify-center py-0.5">
      <div className="relative h-24 w-24 sm:h-28 sm:w-28">
        <svg
          viewBox="0 0 104 104"
          className="h-full w-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="52"
            cy="52"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="6.5"
            className="stroke-line"
          />
          <circle
            cx="52"
            cy="52"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeDasharray={DIAL_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-2xl sm:text-3xl font-bold tracking-tight text-ink tabular-nums leading-none">
            {value}
          </span>
          <span className="mt-1.5 text-xs font-medium text-ink-muted">
            {label}
          </span>
        </div>
      </div>
    </div>
  );
});

export const AgsCounterView = memo(function AgsCounterView({
  open,
  onClose,
  courses,
  examTargets,
  onUpdateExamTargets,
  onSelectCourseView,
  onOpenAddPlaylist,
}: AgsCounterViewProps) {
  const todayIso = useTodayIso();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [open]);

  const targets = useMemo(() => resolveExamTargets(examTargets), [examTargets]);
  const [activeTargetId, setActiveTargetId] = useState<string>(() => targets[0].id);

  const activeTarget = useMemo(
    () => targets.find((t) => t.id === activeTargetId) ?? targets[0],
    [targets, activeTargetId]
  );

  useEffect(() => {
    if (activeTarget.id !== activeTargetId) {
      setActiveTargetId(activeTarget.id);
    }
  }, [activeTarget.id, activeTargetId]);

  // Add / Edit Target Editor State
  const [editorMode, setEditorMode] = useState<'add' | 'edit' | null>(null);
  const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formTargetDate, setFormTargetDate] = useState('');
  const [formTargetTime, setFormTargetTime] = useState('10:00');
  const [formStartDate, setFormStartDate] = useState('');
  const [formPresetKey, setFormPresetKey] = useState<'ags-2027' | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Focus management matching PomodoroTool
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const rafId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open]);

  // Escape closes inline editor/delete state first, or closes the popup modal
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editorMode) {
        setEditorMode(null);
        setEditingTargetId(null);
        setFormError(null);
        return;
      }
      if (confirmDeleteId) {
        setConfirmDeleteId(null);
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, editorMode, confirmDeleteId, onClose]);

  // Reset transient editor/delete prompts when reopening modal
  useEffect(() => {
    if (!open) {
      setEditorMode(null);
      setEditingTargetId(null);
      setFormError(null);
      setConfirmDeleteId(null);
    }
  }, [open]);

  const openAddForm = () => {
    setEditorMode('add');
    setEditingTargetId(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormTargetDate(addDaysIso(todayIso, 30));
    setFormTargetTime('10:00');
    setFormStartDate(todayIso);
    setFormPresetKey(undefined);
    setFormError(null);
    setConfirmDeleteId(null);
  };

  const openEditForm = (target: ExamTarget) => {
    setEditorMode('edit');
    setEditingTargetId(target.id);
    setFormTitle(target.title);
    setFormSubtitle(target.subtitle ?? '');
    setFormTargetDate(target.targetDate);
    setFormTargetTime(target.targetTime ?? '10:00');
    setFormStartDate(target.startDate ?? '');
    setFormPresetKey(target.presetKey);
    setFormError(null);
    setConfirmDeleteId(null);
  };

  const closeEditor = () => {
    setEditorMode(null);
    setEditingTargetId(null);
    setFormError(null);
  };

  const applyPreset = (preset: ExamTargetPreset) => {
    setFormTitle(preset.title);
    setFormSubtitle(preset.subtitle);
    setFormTargetTime(preset.defaultTime);
    setFormTargetDate(preset.fixedDate ?? addDaysIso(todayIso, preset.suggestedOffsetDays));
    setFormStartDate(preset.fixedStartDate ?? todayIso);
    setFormPresetKey(preset.presetKey);
    setFormError(null);
  };

  const handleSaveTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = formTitle.trim();
    if (!trimmedTitle) {
      setFormError('Lütfen bir sınav veya hedef adı girin.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formTargetDate)) {
      setFormError('Lütfen geçerli bir hedef tarihi seçin.');
      return;
    }
    if (formStartDate && /^\d{4}-\d{2}-\d{2}$/.test(formStartDate) && formStartDate >= formTargetDate) {
      setFormError('Hazırlık başlangıç tarihi hedef tarihinden önce olmalıdır.');
      return;
    }

    const effectivePresetKey =
      formPresetKey === 'ags-2027' && formTargetDate === AGS_EXAM_DATE_ISO
        ? 'ags-2027'
        : undefined;

    if (editorMode === 'edit' && editingTargetId) {
      const sanitized = sanitizeExamTarget(
        {
          id: editingTargetId,
          title: trimmedTitle,
          subtitle: formSubtitle.trim() || undefined,
          targetDate: formTargetDate,
          targetTime: formTargetTime || '10:00',
          startDate: formStartDate || undefined,
          presetKey: effectivePresetKey,
        },
        0
      );
      if (!sanitized) {
        setFormError('Hedef bilgileri doğrulanamadı. Lütfen alanları kontrol edin.');
        return;
      }
      const nextTargets = targets.map((t) => (t.id === editingTargetId ? sanitized : t));
      onUpdateExamTargets(nextTargets);
      setActiveTargetId(sanitized.id);
      closeEditor();
      return;
    }

    if (targets.length >= MAX_EXAM_TARGETS) {
      setFormError(`En fazla ${MAX_EXAM_TARGETS} sınav/hedef sayacı ekleyebilirsin.`);
      return;
    }

    const newId = createCustomExamTargetId(targets.map((t) => t.id));
    const sanitized = sanitizeExamTarget(
      {
        id: newId,
        title: trimmedTitle,
        subtitle: formSubtitle.trim() || undefined,
        targetDate: formTargetDate,
        targetTime: formTargetTime || '10:00',
        startDate: formStartDate || undefined,
        presetKey: effectivePresetKey,
      },
      targets.length
    );
    if (!sanitized) {
      setFormError('Hedef bilgileri doğrulanamadı. Lütfen alanları kontrol edin.');
      return;
    }
    const nextTargets = [...targets, sanitized];
    onUpdateExamTargets(nextTargets);
    setActiveTargetId(sanitized.id);
    closeEditor();
  };

  const handleDeleteTarget = (targetId: string) => {
    const remaining = targets.filter((t) => t.id !== targetId);
    const nextTargets = remaining.length > 0 ? remaining : [{ ...DEFAULT_AGS_EXAM_TARGET }];
    onUpdateExamTargets(nextTargets);
    setActiveTargetId(nextTargets[0].id);
    setConfirmDeleteId(null);
    if (editingTargetId === targetId) {
      closeEditor();
    }
  };

  const resolved = useMemo(() => resolveExamTargetSession(activeTarget), [activeTarget]);
  const { session } = resolved;
  const isOfficialAgs = resolved.showOfficialAgsMilestones;

  const parts = useMemo(
    () => computeCountdownParts(session.targetIso, nowMs, session.cycleStartIso),
    [session.targetIso, session.cycleStartIso, nowMs]
  );

  // Playlists are associated strictly with MEB-AGS 2027, never custom targets
  const readiness = useMemo(
    () =>
      isOfficialAgs
        ? buildAgsCourseReadinessSummary(courses, session.examDateIso, todayIso)
        : null,
    [isOfficialAgs, courses, session.examDateIso, todayIso]
  );

  const targetSummaries = useMemo(() => {
    return targets.map((t) => {
      const r = resolveExamTargetSession(t);
      const p = computeCountdownParts(r.session.targetIso, nowMs, r.session.cycleStartIso);
      return {
        target: t,
        resolved: r,
        parts: p,
      };
    });
  }, [targets, nowMs]);

  const sortedTargetSummaries = useMemo(() => {
    return [...targetSummaries].sort((a, b) =>
      a.target.targetDate.localeCompare(b.target.targetDate)
    );
  }, [targetSummaries]);

  if (!open) return null;

  const summaryText = isOfficialAgs
    ? formatRemainingSummaryTurkish(session, parts)
    : formatTargetRemainingSummaryTurkish(session.title, parts);

  const daysRatio = parts.isPassed
    ? 0
    : Math.max(0.03, Math.min(1, parts.days / resolved.daysDialMax));

  const readinessOverviewParts: string[] = [];
  if (readiness && readiness.totalPlannedCount > 0) {
    readinessOverviewParts.push(`${readiness.totalPlannedCount} planlı ders`);
    if (readiness.onTrackCount > 0) {
      readinessOverviewParts.push(`${readiness.onTrackCount} yetişiyor`);
    }
    if (readiness.tightCount > 0) {
      readinessOverviewParts.push(`${readiness.tightCount} sınırda`);
    }
    if (readiness.lateCount > 0) {
      readinessOverviewParts.push(`${readiness.lateCount} aşıyor`);
    }
    if (readiness.completedPlannedCount > 0) {
      readinessOverviewParts.push(`${readiness.completedPlannedCount} tamamlandı`);
    }
  }

  const canAddMore = targets.length < MAX_EXAM_TARGETS;
  const canDeleteActive = targets.length > 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-counter-modal-title"
      data-testid="ags-counter-view"
      className="fixed inset-0 z-50 flex flex-col bg-page text-ink overflow-hidden"
    >
      {/* Top Panel Header matching PomodoroTool */}
      <header className="shrink-0 bg-surface border-b border-line px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-tint text-primary dark:text-accent">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="exam-counter-modal-title"
                className="font-display text-lg sm:text-xl font-bold text-ink truncate"
              >
                Sınav ve Hedef Sayaçları
              </h2>
              <p className="text-xs text-ink-muted truncate">
                Özelleştirilebilir sınav takibi ve MEB-AGS yetişme analizi
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openAddForm}
              disabled={!canAddMore}
              data-testid="exam-target-add-btn"
              title={
                canAddMore
                  ? 'Yeni sınav veya çalışma hedefi ekle'
                  : `En fazla ${MAX_EXAM_TARGETS} hedef ekleyebilirsin`
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Yeni Hedef</span>
            </button>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              data-testid="ags-counter-close-btn"
              aria-label="Sınav sayaçlarını kapat"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-ink-body hover:bg-surface-hover hover:text-ink transition-colors shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Kapat</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Workspace */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        <div className="max-w-5xl mx-auto space-y-7">
          {/* Multi-Target Switcher & Active Target Title */}
          <section className="pb-4 border-b border-line space-y-4">
            <div
              role="tablist"
              aria-label="Sınav ve çalışma hedefleri"
              data-testid="exam-target-tabs"
              className="flex flex-wrap items-center gap-1.5"
            >
              {targetSummaries.map(({ target, parts: itemParts }) => {
                const isSelected = target.id === activeTarget.id;
                return (
                  <button
                    key={target.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`exam-target-tab-${target.id}`}
                    onClick={() => {
                      setActiveTargetId(target.id);
                      setConfirmDeleteId(null);
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'border-primary bg-primary-soft text-primary dark:text-accent font-semibold'
                        : 'border-line bg-surface text-ink-body hover:border-line-strong hover:bg-surface-hover/65 hover:text-ink font-medium'
                    }`}
                  >
                    <span className="truncate max-w-[180px]">{target.title}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {itemParts.isPassed
                        ? 'Geçti'
                        : itemParts.days > 0
                          ? `${itemParts.days}g`
                          : `${itemParts.hours}s`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <h1
                  data-testid="exam-target-active-title"
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink [text-wrap:balance]"
                >
                  {session.title}
                </h1>
                <p className="text-sm text-ink-body">{session.subtitle}</p>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 shrink-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-primary dark:text-accent">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{session.dateLabel}</span>
                  </span>
                  <span aria-hidden="true" className="text-line-strong dark:text-brand-navy">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">{session.dayTimeLabel}</span>
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditForm(activeTarget)}
                    data-testid="exam-target-edit-btn"
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Düzenle</span>
                  </button>

                  {canDeleteActive &&
                    (confirmDeleteId === activeTarget.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteTarget(activeTarget.id)}
                          data-testid="exam-target-confirm-delete-btn"
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-danger-line bg-danger-soft px-2.5 py-1.5 text-xs font-semibold text-danger-ink hover:bg-danger-soft/80 transition-colors whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Sil</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label="Silmeyi iptal et"
                          className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-line bg-surface text-ink-muted hover:text-ink transition-colors"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activeTarget.id)}
                        data-testid="exam-target-delete-btn"
                        aria-label={`${activeTarget.title} hedefini sil`}
                        className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-muted hover:border-danger-line hover:bg-danger-soft hover:text-danger-ink transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </section>

          {/* Inline Add / Edit Exam Target Form */}
          {editorMode && (
            <section
              aria-label={editorMode === 'add' ? 'Yeni hedef ekle' : 'Hedefi düzenle'}
              data-testid="exam-target-form"
              className="rounded-xl border border-primary/35 dark:border-primary/45 bg-surface p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-ink">
                    {editorMode === 'add' ? 'Yeni Sınav veya Hedef Ekle' : 'Hedef Bilgilerini Düzenle'}
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Hazır şablonlardan birini seçebilir veya kendi sınav tarihini tanımlayabilirsin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeEditor}
                  aria-label="Formu kapat"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Preset Quick-Fill Row */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-ink-muted">Hızlı şablonlar</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {EXAM_TARGET_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      data-testid={`exam-preset-${preset.key}`}
                      className="inline-flex min-h-[30px] items-center rounded-lg border border-line bg-surface-hover/50 px-2.5 py-1 text-xs font-medium text-ink-body hover:border-primary/50 hover:bg-primary-soft hover:text-primary dark:hover:text-accent transition-colors whitespace-nowrap"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSaveTarget} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="sm:col-span-2 space-y-1">
                    <label
                      htmlFor="exam-target-title-input"
                      className="block text-xs font-medium text-ink-body"
                    >
                      Sınav / Hedef Adı
                    </label>
                    <input
                      id="exam-target-title-input"
                      data-testid="exam-target-title-input"
                      type="text"
                      maxLength={80}
                      value={formTitle}
                      onChange={(e) => {
                        setFormTitle(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="Örn: AÖF Final Sınavları, Vize Haftası"
                      className="w-full min-h-[40px] rounded-lg border border-line-strong bg-page/60 dark:bg-page px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="exam-target-date-input"
                      className="block text-xs font-medium text-ink-body"
                    >
                      Hedef Tarihi
                    </label>
                    <input
                      id="exam-target-date-input"
                      data-testid="exam-target-date-input"
                      type="date"
                      value={formTargetDate}
                      onChange={(e) => {
                        setFormTargetDate(e.target.value);
                        if (e.target.value !== AGS_EXAM_DATE_ISO) {
                          setFormPresetKey(undefined);
                        }
                        if (formError) setFormError(null);
                      }}
                      className="w-full min-h-[40px] rounded-lg border border-line-strong bg-page/60 dark:bg-page px-3 py-2 text-sm font-mono text-ink focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="exam-target-time-input"
                      className="block text-xs font-medium text-ink-body"
                    >
                      Saat
                    </label>
                    <input
                      id="exam-target-time-input"
                      data-testid="exam-target-time-input"
                      type="time"
                      value={formTargetTime}
                      onChange={(e) => setFormTargetTime(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-line-strong bg-page/60 dark:bg-page px-3 py-2 text-sm font-mono text-ink focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="sm:col-span-2 lg:col-span-3 space-y-1">
                    <label
                      htmlFor="exam-target-subtitle-input"
                      className="block text-xs font-medium text-ink-body"
                    >
                      Açıklama (isteğe bağlı)
                    </label>
                    <input
                      id="exam-target-subtitle-input"
                      data-testid="exam-target-subtitle-input"
                      type="text"
                      maxLength={140}
                      value={formSubtitle}
                      onChange={(e) => setFormSubtitle(e.target.value)}
                      placeholder="Örn: Güz dönemi final oturumu veya deneme hedefi"
                      className="w-full min-h-[40px] rounded-lg border border-line-strong bg-page/60 dark:bg-page px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="exam-target-start-input"
                      className="block text-xs font-medium text-ink-body"
                    >
                      Başlangıç (isteğe bağlı)
                    </label>
                    <input
                      id="exam-target-start-input"
                      data-testid="exam-target-start-input"
                      type="date"
                      value={formStartDate}
                      onChange={(e) => {
                        setFormStartDate(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      className="w-full min-h-[40px] rounded-lg border border-line-strong bg-page/60 dark:bg-page px-3 py-2 text-sm font-mono text-ink focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                {formError && (
                  <p
                    role="alert"
                    data-testid="exam-target-form-error"
                    className="text-xs font-medium text-danger-ink"
                  >
                    {formError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closeEditor}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-line-strong bg-surface px-4 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="submit"
                    data-testid="exam-target-save-btn"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{editorMode === 'add' ? 'Hedefi Ekle' : 'Değişiklikleri Kaydet'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Primary Hero Countdown Surface */}
          <section
            aria-label={`${session.title} canlı geri sayım sayacı`}
            className="rounded-xl border border-line bg-surface p-5 sm:p-7 space-y-6"
          >
            <div
              role="timer"
              aria-live="off"
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-6 py-1"
            >
              <CountdownDial
                value={String(parts.days)}
                label="Gün"
                ratio={daysRatio}
                strokeClass="stroke-primary"
              />
              <CountdownDial
                value={padCountdownValue(parts.hours)}
                label="Saat"
                ratio={parts.isPassed ? 0 : parts.hours / 24}
                strokeClass="stroke-brand-sky dark:stroke-accent"
              />
              <CountdownDial
                value={padCountdownValue(parts.minutes)}
                label="Dakika"
                ratio={parts.isPassed ? 0 : parts.minutes / 60}
                strokeClass="stroke-primary"
              />
              <CountdownDial
                value={padCountdownValue(parts.seconds)}
                label="Saniye"
                ratio={parts.isPassed ? 0 : parts.seconds / 60}
                strokeClass="stroke-ink"
              />
            </div>

            {/* Cycle Timeline Progress */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <p className="font-medium text-ink tabular-nums">{summaryText}</p>
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  Dönem ilerlemesi %{parts.progressPercent}
                </span>
              </div>
              <div
                className="h-2 w-full rounded-full bg-surface-tint dark:bg-page overflow-hidden"
                role="progressbar"
                aria-valuenow={parts.progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${session.title} hazırlık dönemi ilerlemesi`}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-navy via-brand-sky to-accent transition-[width] duration-300"
                  style={{ width: `${parts.progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-ink-muted tabular-nums">
                <span>{resolved.cycleStartLabel}</span>
                <span>{session.dateLabel}</span>
              </div>
            </div>

            {/* Quiet Quantitative Footer Strip (Playlist load shown ONLY for MEB-AGS 2027) */}
            <div className="pt-4 border-t border-line flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-ink-muted">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {isOfficialAgs && readiness && readiness.totalRemainingEffectiveSeconds > 0 ? (
                  <>
                    <span>
                      Planlı kalan yük:{' '}
                      <strong className="font-mono tabular-nums text-ink font-semibold">
                        {formatDurationTurkish(readiness.totalRemainingEffectiveSeconds)}
                      </strong>
                    </span>
                    {readiness.requiredDailyMinutes > 0 && (
                      <>
                        <span aria-hidden="true" className="hidden sm:inline">·</span>
                        <span>
                          Sınava yetişmek için ort.{' '}
                          <strong className="font-mono tabular-nums text-ink font-semibold">
                            {readiness.requiredDailyMinutes} dk/gün
                          </strong>
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  <span>{session.examDurationNote}</span>
                )}
              </div>
              <span>Saat dilimi: Türkiye (UTC+03:00)</span>
            </div>
          </section>

          {/* Lower Section: MEB-AGS shows Course Readiness + ÖSYM Milestones; Custom targets show Targets Summary only */}
          {isOfficialAgs && readiness ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Left: Active Courses Exam Readiness strictly for MEB-AGS 2027 */}
              <section
                aria-labelledby="ags-readiness-heading"
                data-testid="ags-course-readiness-section"
                className="lg:col-span-7 space-y-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3
                    id="ags-readiness-heading"
                    className="font-display text-base font-bold text-ink"
                  >
                    Derslerin Sınava Yetişme Özeti
                  </h3>
                  {readinessOverviewParts.length > 0 && (
                    <span className="text-xs text-ink-muted tabular-nums">
                      {readinessOverviewParts.join(' · ')}
                    </span>
                  )}
                </div>

                {readiness.items.length > 0 ? (
                  <>
                    <ul className="divide-y divide-line border-y border-line">
                      {readiness.items.map((item) => {
                        const finishLabel = item.estimatedFinishDate
                          ? formatTurkishShortDate(item.estimatedFinishDate)
                          : 'Plan yok';

                        let statusText = 'Planlanmamış';
                        let statusTone = 'text-ink-muted';
                        let StatusIcon = Clock;

                        if (item.status === 'completed') {
                          statusText = 'Tamamlandı';
                          statusTone = 'text-success-ink';
                          StatusIcon = CheckCircle2;
                        } else if (item.status === 'on-track' && item.daysBeforeExam !== null) {
                          statusText = `Sınavdan ${item.daysBeforeExam} gün önce bitiyor`;
                          statusTone = 'text-success-ink';
                          StatusIcon = CheckCircle2;
                        } else if (item.status === 'tight' && item.daysBeforeExam !== null) {
                          statusText =
                            item.daysBeforeExam === 0
                              ? 'Tam sınav günü bitiyor'
                              : `Sınavdan ${item.daysBeforeExam} gün önce · tekrar payı dar`;
                          statusTone = 'text-warning-ink';
                          StatusIcon = AlertTriangle;
                        } else if (item.status === 'late' && item.daysBeforeExam !== null) {
                          statusText = `Sınavı ${Math.abs(item.daysBeforeExam)} gün aşıyor`;
                          statusTone = 'text-danger-ink';
                          StatusIcon = AlertTriangle;
                        }

                        return (
                          <li key={item.course.id}>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectCourseView(item.course.id, 'schedule');
                              }}
                              className="w-full py-3 px-1 flex items-center justify-between gap-4 text-left hover:bg-surface-hover/55 transition-colors rounded-md"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-sm font-semibold text-ink truncate">
                                    {item.course.title}
                                  </span>
                                  <span className="font-mono text-xs tabular-nums text-ink-muted shrink-0">
                                    %{item.completionPercent}
                                  </span>
                                </div>
                                <p className="text-xs text-ink-muted truncate">
                                  {item.status === 'completed' ? (
                                    <span>{item.totalVideos} video tamamlandı</span>
                                  ) : (
                                    <span>
                                      {item.remainingVideos} video ({formatDurationTurkish(item.remainingEffectiveSeconds)})
                                      {' · '}
                                      {item.paceLabel}
                                    </span>
                                  )}
                                </p>
                                <p className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusTone}`}>
                                  <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>{statusText}</span>
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 text-right">
                                <div>
                                  <p className="font-mono text-xs font-semibold tabular-nums text-ink">
                                    {item.status === 'completed' ? 'Bitti' : finishLabel}
                                  </p>
                                  <p className="text-xs text-ink-muted">
                                    {item.status === 'completed' ? 'Hazır' : 'Tahmini bitiş'}
                                  </p>
                                </div>
                                <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>

                    {readiness.freeCourseCount > 0 && (
                      <p className="text-xs text-ink-muted">
                        {readiness.freeCourseCount} serbest çalışma dersi takvimli olmadığı için tarih kıyaslamasına dahil edilmedi.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="py-6 border-y border-line space-y-3">
                    <p className="text-sm text-ink-body leading-relaxed">
                      {readiness.freeCourseCount > 0
                        ? 'Aktif derslerin şu anda serbest çalışma modunda. Herhangi bir dersine çalışma çizelgesi tanımladığında, tahmini bitiş tarihinin 8 Mayıs MEB-AGS gününe yetişip yetişmediğini burada görebilirsin.'
                        : 'Bir ders oynatma listesi eklediğinde, tahmini bitiş tarihinin MEB-AGS gününden kaç gün önce veya sonra tamamlanacağını burada karşılaştırabilirsin.'}
                    </p>
                    {onOpenAddPlaylist && readiness.freeCourseCount === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAddPlaylist();
                        }}
                        className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Liste Ekle</span>
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Right: Official 2027 ÖSYM Milestones + Quick Jump to Other Targets */}
              <section
                aria-labelledby="ags-milestones-heading"
                className="lg:col-span-5 space-y-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <GraduationCap
                      className="h-4 w-4 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <h3
                      id="ags-milestones-heading"
                      className="font-display text-base font-bold text-ink"
                    >
                      MEB-AGS 2027 Resmî Takvim
                    </h3>
                  </div>

                  <ul className="divide-y divide-line border-y border-line">
                    {AGS_2027_MILESTONES.map((milestone) => {
                      const info = getMilestoneCountdownInfo(milestone, nowMs);
                      const isExamRow = milestone.id === 'ags-exam';
                      const statusTone =
                        info.status === 'active'
                          ? 'text-warning-ink font-semibold'
                          : info.status === 'completed'
                            ? 'text-ink-muted'
                            : isExamRow
                              ? 'text-primary dark:text-accent font-semibold'
                              : 'text-ink-body';

                      return (
                        <li
                          key={milestone.id}
                          className={`py-2.5 flex items-baseline justify-between gap-3 ${
                            isExamRow ? 'text-primary dark:text-accent' : 'text-ink'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold truncate">
                              {milestone.label}
                            </p>
                            <p className="text-xs text-ink-muted truncate">
                              {milestone.detail}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-xs font-medium tabular-nums">
                              {milestone.dateText}
                            </p>
                            <p className={`font-mono text-xs tabular-nums ${statusTone}`}>
                              {info.labelText}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="pt-1 space-y-1.5 text-xs leading-relaxed text-ink-muted">
                    <p className="text-ink-body">{session.scopeSummary}</p>
                    <p>Kaynak: ÖSYM 2027 Sınav Takvimi</p>
                  </div>
                </div>

                {targets.length > 1 && (
                  <div className="space-y-2.5 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-ink-muted">
                        Diğer Hedeflerin
                      </h4>
                      <span className="font-mono text-xs tabular-nums text-ink-muted">
                        {targets.length - 1} hedef
                      </span>
                    </div>
                    <ul className="divide-y divide-line border-y border-line">
                      {sortedTargetSummaries
                        .filter(({ target }) => target.id !== activeTarget.id)
                        .map(({ target, resolved: itemResolved, parts: itemParts }) => (
                          <li key={target.id}>
                            <button
                              type="button"
                              onClick={() => setActiveTargetId(target.id)}
                              className="w-full py-2 px-1 flex items-center justify-between gap-3 text-left hover:bg-surface-hover/55 rounded-md transition-colors"
                            >
                              <span className="text-xs font-semibold text-ink truncate">
                                {target.title}
                              </span>
                              <span className="font-mono text-xs tabular-nums text-ink-muted shrink-0">
                                {itemResolved.session.dateLabel} ·{' '}
                                {itemParts.isPassed ? 'Geçti' : `${itemParts.days}g`}
                              </span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* Custom Target View: Clean Targets Overview WITHOUT any playlist association */
            <section
              aria-labelledby="custom-targets-overview-heading"
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <h3
                    id="custom-targets-overview-heading"
                    className="font-display text-base font-bold text-ink"
                  >
                    Tüm Hedeflerin Özeti
                  </h3>
                </div>
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  {targets.length}/{MAX_EXAM_TARGETS}
                </span>
              </div>

              <ul className="divide-y divide-line border-y border-line">
                {sortedTargetSummaries.map(({ target, resolved: itemResolved, parts: itemParts }) => {
                  const isCurrent = target.id === activeTarget.id;
                  const statusLabel = itemParts.isPassed
                    ? 'Tarihi geçti'
                    : itemParts.days > 0
                      ? `${itemParts.days} gün kaldı`
                      : `${itemParts.hours} saat ${itemParts.minutes} dk`;

                  return (
                    <li key={target.id}>
                      <button
                        type="button"
                        onClick={() => setActiveTargetId(target.id)}
                        className={`w-full py-3 px-2 flex items-baseline justify-between gap-3 text-left rounded-md transition-colors ${
                          isCurrent
                            ? 'text-primary dark:text-accent bg-primary-soft/45'
                            : 'text-ink hover:bg-surface-hover/55'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {target.title}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            {target.subtitle || 'Kişisel sınav / hedef sayacı'}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-xs font-medium tabular-nums">
                            {itemResolved.session.dateLabel}
                          </p>
                          <p
                            className={`font-mono text-xs tabular-nums ${
                              itemParts.isPassed
                                ? 'text-ink-muted'
                                : isCurrent
                                  ? 'text-primary dark:text-accent font-semibold'
                                  : 'text-ink-body'
                            }`}
                          >
                            {statusLabel}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <p className="text-xs leading-relaxed text-ink-muted">
                Özel hedefler yalnızca tarih ve zaman geri sayımı olarak takip edilir; oynatma listelerinin yetişme analizi yalnızca MEB-AGS 2027 sayacında hesaplanır.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
});
