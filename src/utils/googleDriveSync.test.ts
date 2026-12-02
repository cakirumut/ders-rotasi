import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeDriveFolderUrl,
  compareSyncTimestamps,
  isValidDriveId,
} from './googleDriveSync';

test('isValidDriveId and buildSafeDriveFolderUrl validate Google Drive IDs safely', () => {
  assert.equal(isValidDriveId('1AbCdefGhIjKlMnOpQrStUvWxYz_01234'), true);
  assert.equal(isValidDriveId('short'), false);
  assert.equal(isValidDriveId('javascript:alert(1)'), false);
  assert.equal(isValidDriveId('../etc/passwd'), false);

  assert.equal(
    buildSafeDriveFolderUrl('1AbCdefGhIjKlMnOpQrStUvWxYz_01234'),
    'https://drive.google.com/drive/folders/1AbCdefGhIjKlMnOpQrStUvWxYz_01234'
  );
  assert.equal(buildSafeDriveFolderUrl('bad/id?x=1'), null);
  assert.equal(buildSafeDriveFolderUrl(null), null);
});

test('compareSyncTimestamps identifies remote-newer, local-newer, and equal timestamps', () => {
  assert.equal(
    compareSyncTimestamps('2026-12-01T10:00:00.000Z', '2026-12-01T10:05:00.000Z'),
    'remote-newer'
  );
  assert.equal(
    compareSyncTimestamps('2026-12-01T10:05:00.000Z', '2026-12-01T10:00:00.000Z'),
    'local-newer'
  );
  assert.equal(
    compareSyncTimestamps('2026-12-01T10:00:00.000Z', '2026-12-01T10:00:02.000Z'),
    'equal'
  );
  assert.equal(compareSyncTimestamps(undefined, '2026-12-01T10:00:00.000Z'), 'unknown');
});
