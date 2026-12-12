import { memo, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';

interface HeaderCourseSwitcherProps {
  courses: CoursePlaylist[];
  activeCourse: CoursePlaylist;
  onSelectCourse: (courseId: string) => void;
}

export const HeaderCourseSwitcher = memo(function HeaderCourseSwitcher({
  courses,
  activeCourse,
  onSelectCourse,
}: HeaderCourseSwitcherProps) {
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

  return (
    <div ref={containerRef} className="relative inline-block max-w-full min-w-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Oynatma listesi değiştir"
        data-testid="course-switcher-btn"
        className="inline-flex min-h-[34px] max-w-full items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs sm:text-sm font-semibold text-ink hover:border-primary/60 hover:bg-surface-hover transition-colors min-w-0"
      >
        <span className="truncate max-w-[220px] sm:max-w-[300px]">{activeCourse.title}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Oynatma Listeleri"
          className="absolute left-0 mt-1.5 w-72 max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto rounded-xl border border-line-strong dark:border-line bg-surface py-1.5 shadow-lg z-40"
        >
          {courses.map((course) => {
            const isSelected = course.id === activeCourse.id;
            return (
              <button
                key={course.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onSelectCourse(course.id);
                  setOpen(false);
                }}
                className={`flex w-full min-h-[38px] items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs sm:text-sm transition-colors ${
                  isSelected
                    ? 'bg-primary/10 font-semibold text-primary dark:bg-primary/15 dark:text-accent'
                    : 'font-medium text-ink-body hover:bg-surface-hover hover:text-ink'
                }`}
              >
                <span className="truncate">{course.title}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
