export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file' as const;
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly' as const;

/**
 * All OAuth scopes configured for this application.
 * IMPORTANT: Google rejects requesting YouTube and Drive scopes together in the
 * same OAuth authorization request (Error 400: invalid_request). Always request
 * a single service scope at a time via `getScopeForService`.
 */
export const SCOPES = [DRIVE_SCOPE, YOUTUBE_SCOPE] as const;

export type GoogleService = 'drive' | 'youtube';

export interface InMemoryTokenSnapshot {
  ownerUid: string | null;
  driveAccessToken: string | null;
  youtubeAccessToken: string | null;
}

export function getScopeForService(service: GoogleService): string {
  return service === 'drive' ? DRIVE_SCOPE : YOUTUBE_SCOPE;
}

/**
 * Strictly in-memory store for separate short-lived OAuth access tokens.
 * Tokens are never persisted to localStorage or sessionStorage.
 * Switching to a different Google account (uid) automatically clears the
 * other service's token to prevent cross-account leakage.
 */
export class GoogleTokenStore {
  private ownerUid: string | null = null;
  private driveAccessToken: string | null = null;
  private youtubeAccessToken: string | null = null;

  setToken(service: GoogleService, ownerUid: string, accessToken: string): InMemoryTokenSnapshot {
    if (this.ownerUid !== null && this.ownerUid !== ownerUid) {
      this.driveAccessToken = null;
      this.youtubeAccessToken = null;
    }
    this.ownerUid = ownerUid;
    if (service === 'drive') {
      this.driveAccessToken = accessToken;
    } else {
      this.youtubeAccessToken = accessToken;
    }
    return this.getSnapshot();
  }

  syncSessionUser(ownerUid: string | null): InMemoryTokenSnapshot {
    if (!ownerUid) {
      this.clearAll();
      return this.getSnapshot();
    }
    if (this.ownerUid !== null && this.ownerUid !== ownerUid) {
      this.driveAccessToken = null;
      this.youtubeAccessToken = null;
    }
    this.ownerUid = ownerUid;
    return this.getSnapshot();
  }

  clearToken(service: GoogleService): InMemoryTokenSnapshot {
    if (service === 'drive') {
      this.driveAccessToken = null;
    } else {
      this.youtubeAccessToken = null;
    }
    return this.getSnapshot();
  }

  clearAll(): InMemoryTokenSnapshot {
    this.ownerUid = null;
    this.driveAccessToken = null;
    this.youtubeAccessToken = null;
    return this.getSnapshot();
  }

  getToken(service: GoogleService): string | null {
    return service === 'drive' ? this.driveAccessToken : this.youtubeAccessToken;
  }

  getSnapshot(): InMemoryTokenSnapshot {
    return {
      ownerUid: this.ownerUid,
      driveAccessToken: this.driveAccessToken,
      youtubeAccessToken: this.youtubeAccessToken,
    };
  }
}
