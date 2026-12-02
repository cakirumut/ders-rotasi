export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly' as const;

/**
 * OAuth scopes configured for optional YouTube playlist import.
 * Profile sign-in for Firebase Auth / Firestore requests NO extra OAuth scopes.
 */
export const SCOPES = [YOUTUBE_SCOPE] as const;

export type GoogleService = 'youtube';

export interface InMemoryTokenSnapshot {
  ownerUid: string | null;
  youtubeAccessToken: string | null;
}

export function getScopeForService(_service: GoogleService): string {
  return YOUTUBE_SCOPE;
}

/**
 * Strictly in-memory store for short-lived YouTube OAuth access tokens.
 * Tokens are never persisted to localStorage or sessionStorage.
 * Switching to a different Google account (uid) automatically clears the
 * previous account's token to prevent cross-account leakage.
 */
export class GoogleTokenStore {
  private ownerUid: string | null = null;
  private youtubeAccessToken: string | null = null;

  setToken(_service: GoogleService, ownerUid: string, accessToken: string): InMemoryTokenSnapshot {
    if (this.ownerUid !== null && this.ownerUid !== ownerUid) {
      this.youtubeAccessToken = null;
    }
    this.ownerUid = ownerUid;
    this.youtubeAccessToken = accessToken;
    return this.getSnapshot();
  }

  syncSessionUser(ownerUid: string | null): InMemoryTokenSnapshot {
    if (!ownerUid) {
      this.clearAll();
      return this.getSnapshot();
    }
    if (this.ownerUid !== null && this.ownerUid !== ownerUid) {
      this.youtubeAccessToken = null;
    }
    this.ownerUid = ownerUid;
    return this.getSnapshot();
  }

  clearToken(_service: GoogleService): InMemoryTokenSnapshot {
    this.youtubeAccessToken = null;
    return this.getSnapshot();
  }

  clearAll(): InMemoryTokenSnapshot {
    this.ownerUid = null;
    this.youtubeAccessToken = null;
    return this.getSnapshot();
  }

  getToken(_service: GoogleService): string | null {
    return this.youtubeAccessToken;
  }

  getSnapshot(): InMemoryTokenSnapshot {
    return {
      ownerUid: this.ownerUid,
      youtubeAccessToken: this.youtubeAccessToken,
    };
  }
}
