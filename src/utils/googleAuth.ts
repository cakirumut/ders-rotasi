import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';
import {
  GoogleTokenStore,
  SCOPES,
  YOUTUBE_SCOPE,
  getScopeForService,
  type GoogleService,
} from './googleAuthTokens';

export { SCOPES, YOUTUBE_SCOPE, type GoogleService };

export interface GoogleAccountProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface GoogleAuthTokens {
  youtubeAccessToken: string | null;
}

export interface GoogleProfileSignInResult extends GoogleAuthTokens {
  profile: GoogleAccountProfile;
}

export interface GoogleServiceSignInResult extends GoogleAuthTokens {
  profile: GoogleAccountProfile;
  accessToken: string;
}

// Access tokens are cached strictly in JS memory — never stored in localStorage/sessionStorage.
const tokenStore = new GoogleTokenStore();

function toProfile(user: User): GoogleAccountProfile {
  return {
    uid: user.uid,
    displayName: user.displayName || user.email || 'Google Hesabı',
    email: user.email || '',
    photoURL: user.photoURL || null,
    emailVerified: Boolean(user.emailVerified),
  };
}

/**
 * Listens to Firebase Auth persistent session.
 * Restores the signed-in Google profile (name/email/avatar/uid) across reloads
 * so Firestore cloud sync activates automatically.
 */
export function initGoogleAuth(
  onProfileChanged: (profile: GoogleAccountProfile, tokens: GoogleAuthTokens) => void,
  onSignedOut: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      const snapshot = tokenStore.syncSessionUser(user.uid);
      onProfileChanged(toProfile(user), {
        youtubeAccessToken: snapshot.youtubeAccessToken,
      });
    } else {
      tokenStore.clearAll();
      onSignedOut();
    }
  });
}

/**
 * Standard Google profile sign-in (name, email, avatar ONLY — zero Drive/YouTube scopes).
 * Used for Firebase Auth and Firestore cloud database persistence.
 */
export async function signInWithGoogle(
  loginHintEmail?: string
): Promise<GoogleProfileSignInResult> {
  const provider = new GoogleAuthProvider();
  if (loginHintEmail && loginHintEmail.trim()) {
    provider.setCustomParameters({ login_hint: loginHintEmail.trim() });
  } else {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  const result = await signInWithPopup(auth, provider);
  const snapshot = tokenStore.syncSessionUser(result.user.uid);
  return {
    profile: toProfile(result.user),
    youtubeAccessToken: snapshot.youtubeAccessToken,
  };
}

/**
 * Optional YouTube-only scope request used exclusively inside AddPlaylistModal
 * when the user imports private/unlisted YouTube playlists.
 */
export async function signInForYouTube(
  loginHintEmail?: string
): Promise<GoogleServiceSignInResult> {
  const provider = new GoogleAuthProvider();
  provider.addScope(getScopeForService('youtube'));
  if (loginHintEmail && loginHintEmail.trim()) {
    provider.setCustomParameters({ login_hint: loginHintEmail.trim() });
  } else {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('YouTube erişim anahtarı alınamadı. Lütfen tekrar deneyin.');
  }
  const snapshot = tokenStore.setToken('youtube', result.user.uid, credential.accessToken);
  return {
    profile: toProfile(result.user),
    accessToken: credential.accessToken,
    youtubeAccessToken: snapshot.youtubeAccessToken,
  };
}

export function getYouTubeAccessToken(): string | null {
  return tokenStore.getToken('youtube');
}

export function clearYouTubeAccessToken(): void {
  tokenStore.clearToken('youtube');
}

export async function signOutGoogle(): Promise<void> {
  tokenStore.clearAll();
  await auth.signOut();
}
