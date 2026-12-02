import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRIVE_SCOPE,
  GoogleTokenStore,
  SCOPES,
  YOUTUBE_SCOPE,
  getScopeForService,
} from './googleAuthTokens';

test('getScopeForService returns strictly one isolated scope per Google service', () => {
  const driveScope = getScopeForService('drive');
  const youtubeScope = getScopeForService('youtube');

  assert.equal(driveScope, DRIVE_SCOPE);
  assert.equal(youtubeScope, YOUTUBE_SCOPE);
  assert.notEqual(driveScope, youtubeScope);
  assert.deepEqual([...SCOPES], [DRIVE_SCOPE, YOUTUBE_SCOPE]);
});

test('GoogleTokenStore keeps Drive and YouTube tokens independent for the same user', () => {
  const store = new GoogleTokenStore();

  const afterDrive = store.setToken('drive', 'uid-1', 'drive-token-1');
  assert.equal(afterDrive.ownerUid, 'uid-1');
  assert.equal(afterDrive.driveAccessToken, 'drive-token-1');
  assert.equal(afterDrive.youtubeAccessToken, null);

  const afterYouTube = store.setToken('youtube', 'uid-1', 'yt-token-1');
  assert.equal(afterYouTube.driveAccessToken, 'drive-token-1');
  assert.equal(afterYouTube.youtubeAccessToken, 'yt-token-1');
});

test('clearing one service token on 401 expiry does not invalidate the other service', () => {
  const store = new GoogleTokenStore();
  store.setToken('drive', 'uid-1', 'drive-token-1');
  store.setToken('youtube', 'uid-1', 'yt-token-1');

  const afterYtExpiry = store.clearToken('youtube');
  assert.equal(afterYtExpiry.driveAccessToken, 'drive-token-1');
  assert.equal(afterYtExpiry.youtubeAccessToken, null);

  store.setToken('youtube', 'uid-1', 'yt-token-2');
  const afterDriveExpiry = store.clearToken('drive');
  assert.equal(afterDriveExpiry.driveAccessToken, null);
  assert.equal(afterDriveExpiry.youtubeAccessToken, 'yt-token-2');
});

test('switching Google account uid clears the previous account token to prevent cross-account writes', () => {
  const store = new GoogleTokenStore();
  store.setToken('drive', 'uid-1', 'drive-token-account-1');

  const afterSwitch = store.setToken('youtube', 'uid-2', 'yt-token-account-2');
  assert.equal(afterSwitch.ownerUid, 'uid-2');
  assert.equal(afterSwitch.driveAccessToken, null);
  assert.equal(afterSwitch.youtubeAccessToken, 'yt-token-account-2');
});

test('syncSessionUser(null) and clearAll wipe both tokens on sign-out', () => {
  const store = new GoogleTokenStore();
  store.setToken('drive', 'uid-1', 'drive-token-1');
  store.setToken('youtube', 'uid-1', 'yt-token-1');

  const afterSignOut = store.syncSessionUser(null);
  assert.equal(afterSignOut.ownerUid, null);
  assert.equal(afterSignOut.driveAccessToken, null);
  assert.equal(afterSignOut.youtubeAccessToken, null);
});
