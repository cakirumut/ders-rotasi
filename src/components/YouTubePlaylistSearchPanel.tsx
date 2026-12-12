import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  ListVideo,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import { extractYouTubePlaylistId } from '../utils/playlistParser';
import { searchGuestSamplePlaylists } from '../utils/guestMode';
import type {
  YouTubePlaylistSearchResult,
  YouTubeSearchSort,
} from '../utils/youtubeSearchParser';

interface YouTubePlaylistSearchPanelProps {
  isGuest: boolean;
  existingPlaylistIds: Set<string>;
  selectedPlaylistId: string | null;
  importingPlaylistId: string | null;
  onSelectPlaylist: (result: YouTubePlaylistSearchResult) => void;
  onDetectedDirectLink: (rawUrl: string, listId: string) => void;
}

const SORT_OPTIONS: { id: YouTubeSearchSort; label: string }[] = [
  { id: 'relevance', label: 'En Alakalı' },
  { id: 'recent', label: 'En Güncel' },
  { id: 'views', label: 'En Çok İzlenen' },
];

const QUICK_SUGGESTIONS = [
  'TYT Matematik 2027',
  'AGS Tarih',
  'KPSS Vatandaşlık',
  'MEB AGS Coğrafya',
];

export function YouTubePlaylistSearchPanel({
  isGuest,
  existingPlaylistIds,
  selectedPlaylistId,
  importingPlaylistId,
  onSelectPlaylist,
  onDetectedDirectLink,
}: YouTubePlaylistSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<YouTubeSearchSort>('relevance');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [results, setResults] = useState<YouTubePlaylistSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');

  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const executeSearch = useCallback(
    async (rawQuery: string, nextSort: YouTubeSearchSort) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) {
        setSearchError('Aramak için bir ders, konu veya kanal adı yaz.');
        return;
      }

      // Smart link detection: if the user pasted a playlist URL or ID directly, import it right away
      const directListId = extractYouTubePlaylistId(trimmed);
      if (directListId) {
        setSearchError('');
        onDetectedDirectLink(trimmed, directListId);
        return;
      }

      if (trimmed.length < 2) {
        setSearchError('Aramak için en az 2 karakter yaz.');
        return;
      }

      const reqId = ++reqIdRef.current;
      abortRef.current?.abort();
      const abortController = new AbortController();
      abortRef.current = abortController;

      setSearchError('');
      setSearching(true);
      setHasSearched(true);
      setLastSearchedQuery(trimmed);

      try {
        const currentUser = auth.currentUser;
        if (!currentUser) {
          if (isGuest) {
            const demoResults = searchGuestSamplePlaylists(trimmed, nextSort);
            if (reqId !== reqIdRef.current) return;
            setResults(demoResults);
            return;
          }
          if (reqId === reqIdRef.current) {
            setResults([]);
            setSearchError('YouTube araması yapmak için Google hesabınla giriş yap.');
          }
          return;
        }

        let idToken = await currentUser.getIdToken();
        let res = await fetch('/api/playlist/search', {
          method: 'POST',
          signal: abortController.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ query: trimmed, sort: nextSort }),
        });

        if (res.status === 401) {
          idToken = await currentUser.getIdToken(true);
          res = await fetch('/api/playlist/search', {
            method: 'POST',
            signal: abortController.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ query: trimmed, sort: nextSort }),
          });
        }

        const data = (await res.json().catch(() => null)) as {
          results?: YouTubePlaylistSearchResult[];
          error?: string;
        } | null;

        if (reqId !== reqIdRef.current) return;

        if (!res.ok || !data) {
          setResults([]);
          setSearchError(data?.error || 'YouTube araması yapılamadı.');
          return;
        }

        setResults(Array.isArray(data.results) ? data.results : []);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (reqId === reqIdRef.current) {
          setResults([]);
          setSearchError('Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.');
        }
      } finally {
        if (abortRef.current === abortController) {
          abortRef.current = null;
        }
        if (reqId === reqIdRef.current) {
          setSearching(false);
        }
      }
    },
    [isGuest, onDetectedDirectLink]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSearch(query, sort);
  };

  const handleSortChange = (nextSort: YouTubeSearchSort) => {
    setSort(nextSort);
    if (hasSearched && lastSearchedQuery) {
      void executeSearch(lastSearchedQuery, nextSort);
    }
  };

  const handleSuggestionClick = (suggestion: string) => {
    setQuery(suggestion);
    void executeSearch(suggestion, sort);
  };

  return (
    <div className="space-y-3" data-testid="youtube-search-panel">
      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="youtube-playlist-search-input"
            className="text-xs font-semibold text-ink dark:text-ink-body"
          >
            YouTube&apos;da Oynatma Listesi Ara
          </label>
          <div
            role="group"
            aria-label="Arama sıralaması"
            data-testid="youtube-search-sort"
            className="inline-flex items-center gap-0.5 rounded-lg bg-surface-tint p-0.5"
          >
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSortChange(opt.id)}
                aria-pressed={sort === opt.id}
                data-testid={`youtube-sort-${opt.id}`}
                className={`min-h-[28px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  sort === opt.id
                    ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                    : 'text-ink-body dark:text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted"
              aria-hidden="true"
            />
            <input
              id="youtube-playlist-search-input"
              data-testid="youtube-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Konu, ders veya hoca yaz (ör. AGS Tarih 2027)..."
              className="min-h-[40px] w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover pl-9 pr-8 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
            />
            {query.length > 0 && (
              <button
                type="button"
                aria-label="Aramayı temizle"
                onClick={() => {
                  setQuery('');
                  setSearchError('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching}
            data-testid="youtube-search-submit"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {searching ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Aranıyor...</span>
              </>
            ) : (
              <>
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ara</span>
              </>
            )}
          </button>
        </div>
      </form>

      {!hasSearched && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-ink-muted mr-0.5">Hızlı dene:</span>
          {QUICK_SUGGESTIONS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => handleSuggestionClick(item)}
              className="min-h-[28px] rounded-md border border-line bg-surface hover:bg-surface-hover px-2.5 py-1 text-xs text-ink-body hover:text-ink transition-colors"
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {searchError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs text-danger-ink"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{searchError}</span>
        </div>
      )}

      {searching && (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-line bg-surface-hover/45 py-6 text-xs text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
          <span>Güncel oynatma listeleri aranıyor...</span>
        </div>
      )}

      {!searching && hasSearched && !searchError && results.length === 0 && (
        <div className="rounded-lg border border-line bg-surface-hover/45 px-4 py-5 text-center text-xs text-ink-muted">
          &ldquo;{lastSearchedQuery}&rdquo; için herkese açık oynatma listesi bulunamadı. Farklı anahtar kelimeler veya{' '}
          <span className="font-semibold text-ink">En Alakalı</span> sıralamasını deneyebilirsin.
        </div>
      )}

      {!searching && results.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              <strong className="font-semibold text-ink">{results.length}</strong> oynatma listesi bulundu
              {isGuest ? ' (misafir örnek sonuçları)' : ''}
            </span>
            <span>İçeri aktarmak istediğin listeyi seç</span>
          </div>

          <div
            data-testid="youtube-search-results"
            className="max-h-[288px] overflow-y-auto space-y-2 pr-0.5"
          >
            {results.map((item) => {
              const isAlreadyAdded = existingPlaylistIds.has(item.playlistId);
              const isSelected = selectedPlaylistId === item.playlistId;
              const isImporting = importingPlaylistId === item.playlistId;

              return (
                <div
                  key={item.playlistId}
                  data-testid={`youtube-search-result-${item.playlistId}`}
                  className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border p-2.5 transition-colors ${
                    isSelected
                      ? 'border-primary bg-primary-soft/55 dark:bg-primary/15'
                      : 'border-line bg-surface hover:border-line-strong hover:bg-surface-hover/45'
                  }`}
                >
                  {/* Thumbnail + count overlay */}
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-md border border-line bg-surface-tint">
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-ink-muted">
                        <ListVideo className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    {item.videoCountLabel && (
                      <span className="absolute bottom-1 right-1 rounded-sm bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white">
                        {item.videoCountLabel}
                      </span>
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs sm:text-sm font-semibold text-ink line-clamp-2 leading-snug">
                        {item.title}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                      <span className="truncate max-w-[200px] font-medium text-ink-body">
                        {item.channel}
                      </span>
                      {item.updatedText && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.updatedText}</span>
                        </>
                      )}
                      {isAlreadyAdded && (
                        <span
                          data-testid={`youtube-already-added-${item.playlistId}`}
                          className="inline-flex items-center gap-1 rounded-sm border border-line bg-surface-tint px-1.5 py-0.5 text-[11px] font-medium text-ink-body"
                        >
                          <Check className="h-3 w-3 text-primary" aria-hidden="true" />
                          <span>Zaten Ekli</span>
                        </span>
                      )}
                    </div>
                    {item.sampleVideoTitle && (
                      <p className="text-[11px] text-ink-muted truncate">
                        İlk ders: {item.sampleVideoTitle}
                      </p>
                    )}
                  </div>

                  {/* Import Action */}
                  <div className="shrink-0 flex sm:flex-col items-end justify-end">
                    <button
                      type="button"
                      disabled={Boolean(importingPlaylistId)}
                      onClick={() => onSelectPlaylist(item)}
                      data-testid={`youtube-import-btn-${item.playlistId}`}
                      className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                        isSelected
                          ? 'border border-success-line bg-success-soft text-success-ink'
                          : isAlreadyAdded
                            ? 'border border-line-strong bg-surface text-ink-body hover:bg-surface-hover'
                            : 'bg-primary hover:bg-primary-hover text-on-primary'
                      }`}
                    >
                      {isImporting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Alınıyor...</span>
                        </>
                      ) : isSelected ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Seçildi</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isAlreadyAdded ? 'Tekrar Aktar' : 'İçeri Aktar'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
