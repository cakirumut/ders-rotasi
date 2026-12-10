import type { ActiveView } from '../types/study';

export const SIDEBAR_AUTO_HIDE_STORAGE_KEY = 'dersrotasi.sidebar-autohide.v2';
export const SIDEBAR_AUTO_HIDE_DELAY_OPTIONS = [2, 3, 5] as const;
export type SidebarAutoHideDelaySeconds = (typeof SIDEBAR_AUTO_HIDE_DELAY_OPTIONS)[number];

export const DEFAULT_SIDEBAR_AUTO_HIDE_ENABLED = true;
export const DEFAULT_SIDEBAR_AUTO_HIDE_DELAY_SECONDS: SidebarAutoHideDelaySeconds = 5;
export const SIDEBAR_STUDIO_AUTO_CLOSE_DELAY_MS = 2500;

export interface SidebarAutoHideSettings {
  enabled: boolean;
  delaySeconds: SidebarAutoHideDelaySeconds;
}

export const DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS: SidebarAutoHideSettings = {
  enabled: DEFAULT_SIDEBAR_AUTO_HIDE_ENABLED,
  delaySeconds: DEFAULT_SIDEBAR_AUTO_HIDE_DELAY_SECONDS,
};

export function isValidSidebarAutoHideDelay(
  value: unknown
): value is SidebarAutoHideDelaySeconds {
  return value === 2 || value === 3 || value === 5;
}

export function parseSidebarAutoHideSettings(raw: string | null): SidebarAutoHideSettings {
  if (!raw) {
    return { ...DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SidebarAutoHideSettings> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS };
    }
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_SIDEBAR_AUTO_HIDE_ENABLED,
      delaySeconds: isValidSidebarAutoHideDelay(parsed.delaySeconds)
        ? parsed.delaySeconds
        : DEFAULT_SIDEBAR_AUTO_HIDE_DELAY_SECONDS,
    };
  } catch {
    return { ...DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS };
  }
}

export function readSidebarAutoHideSettings(
  storage?: Pick<Storage, 'getItem'> | null
): SidebarAutoHideSettings {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) {
    return { ...DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS };
  }
  try {
    return parseSidebarAutoHideSettings(target.getItem(SIDEBAR_AUTO_HIDE_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS };
  }
}

export function writeSidebarAutoHideSettings(
  settings: SidebarAutoHideSettings,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  const sanitized: SidebarAutoHideSettings = {
    enabled: Boolean(settings.enabled),
    delaySeconds: isValidSidebarAutoHideDelay(settings.delaySeconds)
      ? settings.delaySeconds
      : DEFAULT_SIDEBAR_AUTO_HIDE_DELAY_SECONDS,
  };
  try {
    target.setItem(SIDEBAR_AUTO_HIDE_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

/**
 * Returns the effective inactivity auto-close delay in milliseconds.
 * In StudioView ("Çalışma Ortamı"), the delay is always 2.5 seconds;
 * on all other views it uses the user's configured 2s / 3s / 5s duration.
 */
export function getEffectiveSidebarAutoCloseDelayMs(
  activeView: ActiveView,
  delaySeconds: SidebarAutoHideDelaySeconds
): number {
  if (activeView === 'studio') {
    return SIDEBAR_STUDIO_AUTO_CLOSE_DELAY_MS;
  }
  return delaySeconds * 1000;
}

export interface SidebarAutoCloseGuard {
  isOpen: boolean;
  autoHideEnabled: boolean;
  isEditingCourse: boolean;
  isInputFocused: boolean;
  isCourseMenuOpen: boolean;
  hasBlockingOverlay: boolean;
  isTouchActive: boolean;
}

/**
 * Determines whether the sidebar inactivity auto-close timer should actively
 * count down. Pauses whenever auto-hide is disabled, an input/rename field is
 * focused inside the sidebar, a menu/drawer/modal is open, or a finger is
 * resting on the sidebar.
 */
export function shouldRunSidebarAutoCloseTimer({
  isOpen,
  autoHideEnabled,
  isEditingCourse,
  isInputFocused,
  isCourseMenuOpen,
  hasBlockingOverlay,
  isTouchActive,
}: SidebarAutoCloseGuard): boolean {
  return (
    isOpen &&
    autoHideEnabled &&
    !isEditingCourse &&
    !isInputFocused &&
    !isCourseMenuOpen &&
    !hasBlockingOverlay &&
    !isTouchActive
  );
}

export function isSidebarTextInputElement(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown };
  if (el.isContentEditable === true) return true;
  if (typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
