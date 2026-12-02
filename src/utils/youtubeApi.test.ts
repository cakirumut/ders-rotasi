import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIso8601Duration } from './youtubeApi';

test('parseIso8601Duration converts YouTube Data API ISO 8601 durations to seconds', () => {
  assert.equal(parseIso8601Duration('PT15M29S'), 929);
  assert.equal(parseIso8601Duration('PT1H05M20S'), 3920);
  assert.equal(parseIso8601Duration('PT45S'), 45);
  assert.equal(parseIso8601Duration('PT2H'), 7200);
  assert.equal(parseIso8601Duration('P1DT2H3M4S'), 93784);
  assert.equal(parseIso8601Duration(''), 0);
  assert.equal(parseIso8601Duration(undefined), 0);
});
