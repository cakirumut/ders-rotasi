import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIDEBAR_AUTO_HIDE_STORAGE_KEY,
  readSidebarAutoHidePreference,
  shouldAutoHideSidebarOnInteraction,
  shouldScheduleAutoHideOnPointerLeave,
  writeSidebarAutoHidePreference,
} from './sidebarAutoHide';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('readSidebarAutoHidePreference and writeSidebarAutoHidePreference persist boolean state safely', () => {
  const mem = createMemoryStorage();
  assert.equal(readSidebarAutoHidePreference(mem), false);

  writeSidebarAutoHidePreference(true, mem);
  assert.equal(mem.getItem(SIDEBAR_AUTO_HIDE_STORAGE_KEY), '1');
  assert.equal(readSidebarAutoHidePreference(mem), true);

  writeSidebarAutoHidePreference(false, mem);
  assert.equal(mem.getItem(SIDEBAR_AUTO_HIDE_STORAGE_KEY), '0');
  assert.equal(readSidebarAutoHidePreference(mem), false);

  // Null/throwing storage falls back safely to false
  assert.equal(readSidebarAutoHidePreference(null), false);
  const broken = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.equal(readSidebarAutoHidePreference(broken), false);
  assert.doesNotThrow(() => writeSidebarAutoHidePreference(true, broken));
});

test('shouldAutoHideSidebarOnInteraction pauses while editing a course or using its action menu', () => {
  assert.equal(
    shouldAutoHideSidebarOnInteraction({
      autoHideEnabled: true,
      isEditingCourse: false,
      isCourseMenuOpen: false,
    }),
    true
  );
  assert.equal(
    shouldAutoHideSidebarOnInteraction({
      autoHideEnabled: false,
      isEditingCourse: false,
      isCourseMenuOpen: false,
    }),
    false
  );
  assert.equal(
    shouldAutoHideSidebarOnInteraction({
      autoHideEnabled: true,
      isEditingCourse: true,
      isCourseMenuOpen: false,
    }),
    false
  );
  assert.equal(
    shouldAutoHideSidebarOnInteraction({
      autoHideEnabled: true,
      isEditingCourse: false,
      isCourseMenuOpen: true,
    }),
    false
  );
});

test('shouldScheduleAutoHideOnPointerLeave requires pointer entry and no active inline edit/menu', () => {
  assert.equal(
    shouldScheduleAutoHideOnPointerLeave({
      autoHideEnabled: true,
      pointerHasEntered: true,
      isEditingCourse: false,
      isCourseMenuOpen: false,
    }),
    true
  );
  assert.equal(
    shouldScheduleAutoHideOnPointerLeave({
      autoHideEnabled: true,
      pointerHasEntered: false,
      isEditingCourse: false,
      isCourseMenuOpen: false,
    }),
    false
  );
  assert.equal(
    shouldScheduleAutoHideOnPointerLeave({
      autoHideEnabled: true,
      pointerHasEntered: true,
      isEditingCourse: true,
      isCourseMenuOpen: false,
    }),
    false
  );
  assert.equal(
    shouldScheduleAutoHideOnPointerLeave({
      autoHideEnabled: true,
      pointerHasEntered: true,
      isEditingCourse: false,
      isCourseMenuOpen: true,
    }),
    false
  );
});
