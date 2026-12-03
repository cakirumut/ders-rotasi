import React, { memo, useEffect, useRef, useState } from 'react';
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
    <div ref={containerRef} className="relative hidden sm:block min-w-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Oynatma listesi değiştir"
        className="inline-flex items-center gap-1.5 max-w-full rounded-md px-2 py-1 -mx-1 font-semibold text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors min-w-0"
      >
        <span className="truncate">{activeCourse.title}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#5A6B91] dark:text-[#96A9CA] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Oynatma Listeleri"
          className="absolute left-0 mt-1.5 w-72 max-w-[85vw] max-h-72 overflow-y-auto rounded-xl border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] py-1.5 shadow-lg z-50"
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
                className={`flex w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs transition-colors ${
                  isSelected
                    ? 'bg-[#324E90]/10 font-semibold text-[#324E90] dark:bg-[#53A2C7]/15 dark:text-[#CFD661]'
                    : 'font-medium text-[#3B4C75] hover:bg-[#F4F6D2] hover:text-[#162342] dark:text-[#CBD5EB] dark:hover:bg-[#1A284C] dark:hover:text-[#FBFDD8]'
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
