import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubePlaylistData } from './youtubeDataParser';

test('parseYouTubePlaylistData parses modern YouTube lockupViewModel items and continuation token', () => {
  const payload = {
    metadata: {
      playlistMetadataRenderer: { title: 'Python Dersleri' },
    },
    header: {
      playlistHeaderRenderer: {
        ownerText: { runs: [{ text: 'Akademi Kanalı' }] },
      },
    },
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            lockupViewModel: {
                              contentId: 'YYXdXT2l-Gg',
                              contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                              metadata: {
                                lockupMetadataViewModel: {
                                  title: { content: 'Ders 1: Kurulum' },
                                },
                              },
                              contentImage: {
                                thumbnailViewModel: {
                                  overlays: [
                                    {
                                      thumbnailBottomOverlayViewModel: {
                                        badges: [
                                          {
                                            thumbnailBadgeViewModel: {
                                              text: '15:29',
                                            },
                                          },
                                        ],
                                      },
                                    },
                                  ],
                                },
                              },
                            },
                          },
                          {
                            lockupViewModel: {
                              contentId: 'kqtD5dpn9C8',
                              contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                              metadata: {
                                lockupMetadataViewModel: {
                                  title: { content: 'Ders 2: Değişkenler' },
                                },
                              },
                              contentImage: {
                                thumbnailViewModel: {
                                  overlays: [
                                    {
                                      thumbnailBottomOverlayViewModel: {
                                        badges: [
                                          {
                                            thumbnailBadgeViewModel: {
                                              text: '1:02:10',
                                            },
                                          },
                                        ],
                                      },
                                    },
                                  ],
                                },
                              },
                            },
                          },
                          {
                            continuationItemViewModel: {
                              continuationCommand: {
                                innertubeCommand: {
                                  continuationCommand: {
                                    token: 'NEXT_PAGE_TOKEN_123',
                                  },
                                },
                              },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };

  const result = parseYouTubePlaylistData(payload);
  assert.equal(result.title, 'Python Dersleri');
  assert.equal(result.channel, 'Akademi Kanalı');
  assert.equal(result.continuationToken, 'NEXT_PAGE_TOKEN_123');
  assert.equal(result.videos.length, 2);
  assert.deepEqual(result.videos[0], {
    youtubeId: 'YYXdXT2l-Gg',
    title: 'Ders 1: Kurulum',
    durationSeconds: 929,
    channel: 'Akademi Kanalı',
    thumbnailUrl: 'https://i.ytimg.com/vi/YYXdXT2l-Gg/mqdefault.jpg',
  });
  assert.equal(result.videos[1].durationSeconds, 3730);
});

test('parseYouTubePlaylistData still parses legacy playlistVideoRenderer items', () => {
  const legacyPayload = {
    metadata: { playlistMetadataRenderer: { title: 'Eski Liste' } },
    contents: [
      {
        playlistVideoRenderer: {
          videoId: 'dQw4w9WgXcQ',
          title: { runs: [{ text: 'Klasik Video' }] },
          lengthSeconds: '212',
          shortBylineText: { runs: [{ text: 'Kanal A' }] },
        },
      },
    ],
  };

  const result = parseYouTubePlaylistData(legacyPayload);
  assert.equal(result.title, 'Eski Liste');
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].youtubeId, 'dQw4w9WgXcQ');
  assert.equal(result.videos[0].durationSeconds, 212);
  assert.equal(result.videos[0].channel, 'Kanal A');
  assert.equal(result.truncated, undefined);
});

function makeValidVideoId(index: number): string {
  const num = String(index).padStart(4, '0');
  return `vidID_${num}A`;
}

test('parseYouTubePlaylistData marks truncated when items exceed 250 cap and leaves exact 250 untruncated', () => {
  const makeItems = (count: number) =>
    Array.from({ length: count }, (_, idx) => ({
      playlistVideoRenderer: {
        videoId: makeValidVideoId(idx),
        title: { runs: [{ text: `Video ${idx + 1}` }] },
        lengthSeconds: '120',
      },
    }));

  const exact250 = parseYouTubePlaylistData({ contents: makeItems(250) });
  assert.equal(exact250.videos.length, 250);
  assert.equal(exact250.truncated, undefined);

  const over250 = parseYouTubePlaylistData({ contents: makeItems(255) });
  assert.equal(over250.videos.length, 250);
  assert.equal(over250.truncated, true);
});
