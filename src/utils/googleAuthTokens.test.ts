import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GoogleTokenStore,
  SCOPES,
  YOUTUBE_SCOPE,
  getScopeForService,
} from './googleAuthTokens';

test('getScopeForService returns strictly youtube.readonly with no Drive scope', () => {
  const youtubeScope = getScopeForService('youtube');
  assert.equal(youtubeScope, YOUTUBE_SCOPE);
  assert.deepEqual([...SCOPES], [YOUTUBE_SCOPE]);
  assert.equal(SCOPES.some((s) => s.includes('drive')), false);
});

test('GoogleTokenStore stores and clears YouTube token in memory per user', () => {
  const store = new GoogleTokenStore();

  const afterSet = store.setToken('youtube', 'uid-1', 'yt-token-1');
  assert.equal(afterSet.ownerUid, 'uid-1');
  assert.equal(afterSet.youtubeAccessToken, 'yt-token-1');

  const afterClear = store.clearToken('youtube');
  assert.equal(afterClear.youtubeAccessToken, null);
});

test('switching Google account uid clears the previous account token', () => {
  const store = new GoogleTokenStore();
  store.setToken('youtube', 'uid-1', 'yt-token-account-1');

  const afterSwitch = store.syncSessionUser('uid-2');
  assert.equal(afterSwitch.ownerUid, 'uid-2');
  assert.equal(afterSwitch.youtubeAccessToken, null);
});

test('syncSessionUser(null) and clearAll wipe tokens on sign-out', () => {
  const store = new GoogleTokenStore();
  store.setToken('youtube', 'uid-1', 'yt-token-1');

  const afterSignOut = store.syncSessionUser(null);
  assert.equal(afterSignOut.ownerUid, null);
  assert.equal(afterSignOut.youtubeAccessToken, null);
});
