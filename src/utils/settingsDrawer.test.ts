import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SETTINGS_SECTIONS,
  getCloudStatusIndicator,
  resolveActiveSettingsSection,
  shouldCloseOnSwipe,
  type SectionOffsetEntry,
} from './settingsDrawer';

test('SETTINGS_SECTIONS defines all 6 required Turkish sections in order', () => {
  assert.deepEqual(
    SETTINGS_SECTIONS.map((s) => s.label),
    ['Hesap', 'Eşitleme', 'Yedekleme', 'Görünüm', 'Çalışma', 'Veri']
  );
});

test('getCloudStatusIndicator maps green, orange, and red states accurately', () => {
  const synced = getCloudStatusIndicator({
    isGuest: false,
    isOnline: true,
    cloudStatus: 'synced',
    cloudError: null,
    cloudLastSyncedAt: '2026-12-10T10:15:00.000Z',
  });
  assert.equal(synced.tone, 'green');
  assert.equal(synced.shortLabel, 'Eşitlendi');

  const offline = getCloudStatusIndicator({
    isGuest: false,
    isOnline: false,
    cloudStatus: 'synced',
    cloudError: null,
    cloudLastSyncedAt: null,
  });
  assert.equal(offline.tone, 'orange');
  assert.equal(offline.shortLabel, 'Çevrimdışı');

  const pending = getCloudStatusIndicator({
    isGuest: false,
    isOnline: true,
    cloudStatus: 'pending',
    cloudError: null,
    cloudLastSyncedAt: null,
  });
  assert.equal(pending.tone, 'orange');

  const syncing = getCloudStatusIndicator({
    isGuest: false,
    isOnline: true,
    cloudStatus: 'syncing',
    cloudError: null,
    cloudLastSyncedAt: null,
  });
  assert.equal(syncing.tone, 'orange');

  const guest = getCloudStatusIndicator({
    isGuest: true,
    isOnline: true,
    cloudStatus: 'idle',
    cloudError: null,
    cloudLastSyncedAt: null,
  });
  assert.equal(guest.tone, 'orange');
  assert.equal(guest.shortLabel, 'Yerel');

  const error = getCloudStatusIndicator({
    isGuest: false,
    isOnline: true,
    cloudStatus: 'error',
    cloudError: 'Yetki hatası',
    cloudLastSyncedAt: null,
  });
  assert.equal(error.tone, 'red');
  assert.equal(error.shortLabel, 'Hata');
  assert.equal(error.detailText, 'Yetki hatası');
});

test('resolveActiveSettingsSection tracks scroll position and bottom edge', () => {
  const sections: SectionOffsetEntry[] = [
    { id: 'account', offsetTop: 0 },
    { id: 'sync', offsetTop: 220 },
    { id: 'backup', offsetTop: 440 },
    { id: 'appearance', offsetTop: 660 },
    { id: 'study', offsetTop: 880 },
    { id: 'data', offsetTop: 1120 },
  ];

  assert.equal(resolveActiveSettingsSection(0, 500, 1400, sections), 'account');
  assert.equal(resolveActiveSettingsSection(210, 500, 1400, sections), 'sync');
  assert.equal(resolveActiveSettingsSection(430, 500, 1400, sections), 'backup');
  assert.equal(resolveActiveSettingsSection(680, 500, 1400, sections), 'appearance');
  // Reached bottom of scrollable container -> activates last section even if offsetTop > scrollTop
  assert.equal(resolveActiveSettingsSection(895, 500, 1400, sections), 'data');
});

test('shouldCloseOnSwipe distinguishes rightward close swipes from vertical scroll or leftward swipes', () => {
  assert.equal(shouldCloseOnSwipe({ deltaX: 90, deltaY: 12, elapsedMs: 320 }), true);
  assert.equal(shouldCloseOnSwipe({ deltaX: 52, deltaY: 8, elapsedMs: 180 }), true);
  // Too short & slow
  assert.equal(shouldCloseOnSwipe({ deltaX: 40, deltaY: 5, elapsedMs: 400 }), false);
  // Mostly vertical scroll
  assert.equal(shouldCloseOnSwipe({ deltaX: 80, deltaY: 85, elapsedMs: 200 }), false);
  // Leftward swipe
  assert.equal(shouldCloseOnSwipe({ deltaX: -100, deltaY: 5, elapsedMs: 150 }), false);
});
