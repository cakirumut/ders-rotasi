export const SIDEBAR_AUTO_HIDE_STORAGE_KEY = 'dersrotasi.sidebar-autohide.v1';
export const SIDEBAR_AUTO_HIDE_LEAVE_DELAY_MS = 450;

export function readSidebarAutoHidePreference(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return false;
  try {
    return target.getItem(SIDEBAR_AUTO_HIDE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeSidebarAutoHidePreference(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(SIDEBAR_AUTO_HIDE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export interface SidebarAutoHideGuard {
  autoHideEnabled: boolean;
  isEditingCourse: boolean;
  isCourseMenuOpen: boolean;
}

export function shouldAutoHideSidebarOnInteraction({
  autoHideEnabled,
  isEditingCourse,
  isCourseMenuOpen,
}: SidebarAutoHideGuard): boolean {
  return autoHideEnabled && !isEditingCourse && !isCourseMenuOpen;
}

export interface SidebarPointerLeaveGuard extends SidebarAutoHideGuard {
  pointerHasEntered: boolean;
}

export function shouldScheduleAutoHideOnPointerLeave({
  autoHideEnabled,
  pointerHasEntered,
  isEditingCourse,
  isCourseMenuOpen,
}: SidebarPointerLeaveGuard): boolean {
  return (
    autoHideEnabled &&
    pointerHasEntered &&
    !isEditingCourse &&
    !isCourseMenuOpen
  );
}
