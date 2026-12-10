import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS,
  SIDEBAR_AUTO_HIDE_DELAY_OPTIONS,
  SIDEBAR_AUTO_HIDE_STORAGE_KEY,
  SIDEBAR_STUDIO_AUTO_CLOSE_DELAY_MS,
  getEffectiveSidebarAutoCloseDelayMs,
  isSidebarTextInputElement,
  parseSidebarAutoHideSettings,
  readSidebarAutoHideSettings,
  shouldRunSidebarAutoCloseTimer,
  writeSidebarAutoHideSettings,
} from './sidebarAutoHide';

test('defaults are enabled=true and delaySeconds=5 with options 2/3/5', () => {
  assert.deepEqual(SIDEBAR_AUTO_HIDE_DELAY_OPTIONS, [2, 3, 5]);
  assert.deepEqual(DEFAULT_SIDEBAR_AUTO_HIDE_SETTINGS, {
    enabled: true,
    delaySeconds: 5,
  });
  assert.equal(SIDEBAR_STUDIO_AUTO_CLOSE_DELAY_MS, 2500);
});

test('read/writeSidebarAutoHideSettings persists valid settings and falls back cleanly on invalid data', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };

  assert.deepEqual(readSidebarAutoHideSettings(mockStorage), {
    enabled: true,
    delaySeconds: 5,
  });

  writeSidebarAutoHideSettings({ enabled: false, delaySeconds: 2 }, mockStorage);
  assert.deepEqual(readSidebarAutoHideSettings(mockStorage), {
    enabled: false,
    delaySeconds: 2,
  });

  store.set(SIDEBAR_AUTO_HIDE_STORAGE_KEY, '{"enabled":true,"delaySeconds":99}');
  assert.deepEqual(readSidebarAutoHideSettings(mockStorage), {
    enabled: true,
    delaySeconds: 5,
  });

  assert.deepEqual(parseSidebarAutoHideSettings('not-json'), {
    enabled: true,
    delaySeconds: 5,
  });
});

test('getEffectiveSidebarAutoCloseDelayMs returns 2500ms in StudioView and configured delay elsewhere', () => {
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('home', 2), 2000);
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('schedule', 3), 3000);
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('videos', 5), 5000);
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('tools', 5), 5000);
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('studio', 5), 2500);
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('studio', 2), 2500);
  assert.equal(getEffectiveSidebarAutoCloseDelayMs('studio', 3), 2500);
});

test('shouldRunSidebarAutoCloseTimer pauses when disabled, input focused, menu/overlay open, or finger on sidebar', () => {
  const base = {
    isOpen: true,
    autoHideEnabled: true,
    isEditingCourse: false,
    isInputFocused: false,
    isCourseMenuOpen: false,
    hasBlockingOverlay: false,
    isTouchActive: false,
  };

  assert.equal(shouldRunSidebarAutoCloseTimer(base), true);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, isOpen: false }), false);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, autoHideEnabled: false }), false);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, isEditingCourse: true }), false);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, isInputFocused: true }), false);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, isCourseMenuOpen: true }), false);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, hasBlockingOverlay: true }), false);
  assert.equal(shouldRunSidebarAutoCloseTimer({ ...base, isTouchActive: true }), false);
});

test('isSidebarTextInputElement identifies input, textarea, select, and contentEditable elements', () => {
  assert.equal(isSidebarTextInputElement({ tagName: 'INPUT' }), true);
  assert.equal(isSidebarTextInputElement({ tagName: 'textarea' }), true);
  assert.equal(isSidebarTextInputElement({ tagName: 'SELECT' }), true);
  assert.equal(isSidebarTextInputElement({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isSidebarTextInputElement({ tagName: 'BUTTON' }), false);
  assert.equal(isSidebarTextInputElement(null), false);
});
