import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAuthenticatedYouTubePlaylist, parseIso8601Duration } from './youtubeApi';

test('parseIso8601Duration converts YouTube Data API ISO 8601 durations to seconds', () => {
  assert.equal(parseIso8601Duration('PT15M29S'), 929);
  assert.equal(parseIso8601Duration('PT1H05M20S'), 3920);
  assert.equal(parseIso8601Duration('PT45S'), 45);
  assert.equal(parseIso8601Duration('PT2H'), 7200);
  assert.equal(parseIso8601Duration('P1DT2H3M4S'), 93784);
  assert.equal(parseIso8601Duration(''), 0);
  assert.equal(parseIso8601Duration(undefined), 0);
});

test('fetchAuthenticatedYouTubePlaylist flags truncated when >250 items exist across pages', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let pageCalls = 0;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/youtube/v3/playlists?')) {
        return new Response(
          JSON.stringify({
            items: [{ snippet: { title: 'Uzun Liste', channelTitle: 'Akademi' } }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/youtube/v3/playlistItems?')) {
        const startIdx = pageCalls * 50;
        pageCalls += 1;
        const items = Array.from({ length: 50 }, (_, i) => {
          const id = `ytVid_${String(startIdx + i).padStart(5, '0')}`;
          return {
            contentDetails: { videoId: id },
            snippet: { title: `Ders ${startIdx + i + 1}` },
          };
        });
        return new Response(
          JSON.stringify({
            items,
            nextPageToken: `PAGE_${pageCalls}`,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/youtube/v3/videos?')) {
        const idsParam = new URL(url).searchParams.get('id') || '';
        const ids = idsParam.split(',').filter(Boolean);
        return new Response(
          JSON.stringify({
            items: ids.map((id) => ({
              id,
              snippet: { title: `Başlık ${id}`, channelTitle: 'Akademi' },
              contentDetails: { duration: 'PT10M' },
            })),
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await fetchAuthenticatedYouTubePlaylist('PL_TEST_250', 'fake-token');
    assert.equal(result.videos.length, 250);
    assert.equal(result.truncated, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
