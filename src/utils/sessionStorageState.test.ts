import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConfirmDialogConfig,
  formatPopupAuthError,
} from './sessionStorageState';

test('formatPopupAuthError maps known Firebase popup error codes and falls back cleanly', () => {
  assert.equal(
    formatPopupAuthError({ code: 'auth/popup-closed-by-user' }, 'Fallback'),
    'Google giriş penceresi kapatıldı.'
  );
  assert.equal(
    formatPopupAuthError({ code: 'auth/popup-blocked' }, 'Fallback'),
    'Tarayıcı açılır pencereyi engelledi. İzin verip tekrar dene.'
  );
  assert.equal(formatPopupAuthError({ code: 'auth/network-request-failed' }, 'Fallback'), 'Fallback');
  assert.equal(formatPopupAuthError(null, 'Fallback'), 'Fallback');
});

test('buildConfirmDialogConfig builds Turkish confirmation copy for each pending action kind', () => {
  assert.equal(buildConfirmDialogConfig(null), null);

  const emptyTrash = buildConfirmDialogConfig({ kind: 'empty-trash', count: 3 });
  assert.ok(emptyTrash);
  assert.equal(emptyTrash.tone, 'danger');
  assert.match(emptyTrash.description, /3 oynatma listesi/);

  const deleteVideo = buildConfirmDialogConfig({
    kind: 'delete-video',
    videoId: 'v1',
    title: 'Türev 1',
  });
  assert.ok(deleteVideo);
  assert.equal(deleteVideo.tone, 'danger');
  assert.match(deleteVideo.description, /"Türev 1"/);
});
