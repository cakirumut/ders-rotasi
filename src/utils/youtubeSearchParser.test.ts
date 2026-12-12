import test from 'node:test';
import assert from 'node:assert/strict';
import {
  YOUTUBE_SEARCH_SORT_PARAMS,
  isValidYouTubeThumbnailUrl,
  normalizeSearchQuery,
  normalizeSearchSort,
  parseVideoCountText,
  parseYouTubeSearchPlaylists,
} from './youtubeSearchParser';

test('normalizeSearchQuery trims, collapses whitespace, strips control chars, and caps length', () => {
  assert.equal(normalizeSearchQuery('  TYT\t\n Matematik \u0000 2027  '), 'TYT Matematik 2027');
  assert.equal(normalizeSearchQuery('a'.repeat(200)).length, 120);
  assert.equal(normalizeSearchQuery(null), '');
});

test('normalizeSearchSort falls back to relevance for unknown values', () => {
  assert.equal(normalizeSearchSort('recent'), 'recent');
  assert.equal(normalizeSearchSort('views'), 'views');
  assert.equal(normalizeSearchSort('relevance'), 'relevance');
  assert.equal(normalizeSearchSort('invalid'), 'relevance');
  assert.equal(YOUTUBE_SEARCH_SORT_PARAMS.relevance, 'EgIQAw==');
  assert.equal(YOUTUBE_SEARCH_SORT_PARAMS.recent, 'CAISAhAD');
  assert.equal(YOUTUBE_SEARCH_SORT_PARAMS.views, 'CAMSAhAD');
});

test('isValidYouTubeThumbnailUrl allows only https YouTube image hosts', () => {
  assert.equal(
    isValidYouTubeThumbnailUrl('https://i.ytimg.com/vi/CjZlv1GmFWU/hq720.jpg'),
    true
  );
  assert.equal(
    isValidYouTubeThumbnailUrl('https://yt3.ggpht.com/abc123'),
    true
  );
  assert.equal(isValidYouTubeThumbnailUrl('http://i.ytimg.com/vi/abc/hqdefault.jpg'), false);
  assert.equal(isValidYouTubeThumbnailUrl('javascript:alert(1)'), false);
  assert.equal(isValidYouTubeThumbnailUrl('https://evil.example.com/img.jpg'), false);
});

test('parseVideoCountText extracts counts from Turkish and English labels', () => {
  assert.equal(parseVideoCountText('78 ders'), 78);
  assert.equal(parseVideoCountText('164 video'), 164);
  assert.equal(parseVideoCountText('1.250 video'), 1250);
  assert.equal(parseVideoCountText('42 videos'), 42);
  assert.equal(parseVideoCountText('Kurs'), null);
});

test('parseYouTubeSearchPlaylists parses modern lockupViewModel (COURSE & PLAYLIST) and skips non-playlists', () => {
  const payload = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      lockupViewModel: {
                        contentId: 'PL2wqvRc1FjTlt-yzGniaw8APzbPI4fTxm',
                        contentType: 'LOCKUP_CONTENT_TYPE_COURSE',
                        contentImage: {
                          collectionThumbnailViewModel: {
                            primaryThumbnail: {
                              thumbnailViewModel: {
                                image: {
                                  sources: [
                                    {
                                      url: 'https://i.ytimg.com/vi/H0T6yOJG3hU/hq720.jpg',
                                      width: 720,
                                    },
                                  ],
                                },
                                overlays: [
                                  {
                                    thumbnailOverlayBadgeViewModel: {
                                      thumbnailBadges: [
                                        {
                                          thumbnailBadgeViewModel: {
                                            text: '118 ders',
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
                        metadata: {
                          lockupMetadataViewModel: {
                            title: { content: '55 Günde TYT Matematik Kampı 2027' },
                            metadata: {
                              contentMetadataViewModel: {
                                metadataRows: [
                                  {
                                    metadataParts: [
                                      { text: { content: 'Bıyıklı Matematik' } },
                                      { text: { content: 'Kurs' } },
                                      { text: { content: '2 gün önce güncellendi' } },
                                    ],
                                  },
                                  {
                                    metadataParts: [
                                      {
                                        text: {
                                          content:
                                            '1. Gün | Temel İşlem Aritmetiği · 46:43',
                                        },
                                      },
                                    ],
                                  },
                                ],
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      lockupViewModel: {
                        contentId: 'dQw4w9WgXcQ',
                        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                        metadata: {
                          lockupMetadataViewModel: {
                            title: { content: 'Tekil Video (Atlanmalı)' },
                          },
                        },
                      },
                    },
                    {
                      lockupViewModel: {
                        contentId: 'PLVoSZ0D0CB3oqLwG6l_p6CceuLyagc5yM',
                        contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
                        contentImage: {
                          collectionThumbnailViewModel: {
                            primaryThumbnail: {
                              thumbnailViewModel: {
                                image: {
                                  sources: [
                                    { url: 'https://evil.example.com/bad.jpg', width: 720 },
                                  ],
                                },
                                overlays: [
                                  {
                                    thumbnailOverlayBadgeViewModel: {
                                      thumbnailBadges: [
                                        { thumbnailBadgeViewModel: { text: '78 video' } },
                                      ],
                                    },
                                  },
                                ],
                              },
                            },
                          },
                        },
                        metadata: {
                          lockupMetadataViewModel: {
                            title: { content: '49 Günde TYT Matematik' },
                            metadata: {
                              contentMetadataViewModel: {
                                metadataRows: [
                                  {
                                    metadataParts: [
                                      { text: { content: 'Rehber Matematik' } },
                                      { text: { content: 'Oynatma listesi' } },
                                    ],
                                  },
                                ],
                              },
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
  };

  const results = parseYouTubeSearchPlaylists(payload);
  assert.equal(results.length, 2);

  assert.equal(results[0].playlistId, 'PL2wqvRc1FjTlt-yzGniaw8APzbPI4fTxm');
  assert.equal(results[0].title, '55 Günde TYT Matematik Kampı 2027');
  assert.equal(results[0].channel, 'Bıyıklı Matematik');
  assert.equal(results[0].videoCount, 118);
  assert.equal(results[0].videoCountLabel, '118 ders');
  assert.equal(results[0].updatedText, '2 gün önce güncellendi');
  assert.equal(results[0].sampleVideoTitle, '1. Gün | Temel İşlem Aritmetiği · 46:43');
  assert.equal(results[0].thumbnailUrl, 'https://i.ytimg.com/vi/H0T6yOJG3hU/hq720.jpg');
  assert.equal(
    results[0].sourceUrl,
    'https://www.youtube.com/playlist?list=PL2wqvRc1FjTlt-yzGniaw8APzbPI4fTxm'
  );

  // Unsafe thumbnail URL must be stripped
  assert.equal(results[1].playlistId, 'PLVoSZ0D0CB3oqLwG6l_p6CceuLyagc5yM');
  assert.equal(results[1].thumbnailUrl, '');
  assert.equal(results[1].videoCount, 78);
});

test('parseYouTubeSearchPlaylists parses legacy playlistRenderer and deduplicates IDs', () => {
  const payload = {
    items: [
      {
        playlistRenderer: {
          playlistId: 'PLLegacyTest123456789',
          title: { simpleText: 'AGS Tarih Full Tekrar' },
          shortBylineText: { runs: [{ text: 'Tarih Hoca' }] },
          videoCount: '45',
          publishedTimeText: { simpleText: '1 hafta önce güncellendi' },
          thumbnails: [
            {
              thumbnails: [
                { url: 'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg', width: 320 },
              ],
            },
          ],
          videos: [
            {
              childVideoRenderer: {
                title: { simpleText: '1. Ders - İlk Türk Devletleri' },
                lengthText: { simpleText: '38:10' },
              },
            },
          ],
        },
      },
      {
        playlistRenderer: {
          playlistId: 'PLLegacyTest123456789',
          title: { simpleText: 'Duplicate entry' },
        },
      },
    ],
  };

  const results = parseYouTubeSearchPlaylists(payload);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'AGS Tarih Full Tekrar');
  assert.equal(results[0].channel, 'Tarih Hoca');
  assert.equal(results[0].videoCount, 45);
  assert.equal(results[0].videoCountLabel, '45 video');
  assert.equal(results[0].updatedText, '1 hafta önce güncellendi');
  assert.equal(results[0].sampleVideoTitle, '1. Ders - İlk Türk Devletleri · 38:10');
});
