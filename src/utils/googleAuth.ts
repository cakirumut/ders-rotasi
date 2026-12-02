import { getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

import {
  DRIVE_SCOPE,
  GoogleTokenStore,
  SCOPES,
  YOUTUBE_SCOPE,
  getScopeForService,
  type GoogleService,
} from './googleAuthTokens';

export { DRIVE_SCOPE, SCOPES, YOUTUBE_SCOPE, type GoogleService };

export interface GoogleAccountProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}

export interface GoogleAuthTokens {
  driveAccessToken: string | null;
  youtubeAccessToken: string | null;
}

export interface GoogleServiceSignInResult extends GoogleAuthTokens {
  profile: GoogleAccountProfile;
  accessToken: string;
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Access tokens are cached strictly in JS memory — never stored in localStorage/sessionStorage.
const tokenStore = new GoogleTokenStore();

function createServiceProvider(service: GoogleService, loginHintEmail?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  // Request strictly ONE service scope per popup so YouTube and Drive never collide (Google Error 400).
  provider.addScope(getScopeForService(service));
  if (loginHintEmail && loginHintEmail.trim()) {
    provider.setCustomParameters({
      login_hint: loginHintEmail.trim(),
    });
  } else {
    provider.setCustomParameters({
      prompt: 'select_account',
    });
  }
  return provider;
}

function toProfile(user: User): GoogleAccountProfile {
  return {
    uid: user.uid,
    displayName: user.displayName || user.email || 'Google Hesabı',
    email: user.email || '',
    photoURL: user.photoURL || null,
  };
}

/**
 * Listens to Firebase Auth persistent session.
 * Across page reloads, the signed-in Google profile (name/email/avatar) is automatically
 * restored, while the short-lived Drive and YouTube OAuth access tokens remain strictly
 * in memory (null until refreshed via a user click).
 */
export function initGoogleAuth(
  onProfileChanged: (profile: GoogleAccountProfile, tokens: GoogleAuthTokens) => void,
  onSignedOut: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      const snapshot = tokenStore.syncSessionUser(user.uid);
      onProfileChanged(toProfile(user), {
        driveAccessToken: snapshot.driveAccessToken,
        youtubeAccessToken: snapshot.youtubeAccessToken,
      });
    } else {
      tokenStore.clearAll();
      onSignedOut();
    }
  });
}

async function signInForService(
  service: GoogleService,
  loginHintEmail?: string
): Promise<GoogleServiceSignInResult> {
  const provider = createServiceProvider(service, loginHintEmail);
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google erişim anahtarı alınamadı. Lütfen tekrar deneyin.');
  }
  const snapshot = tokenStore.setToken(service, result.user.uid, credential.accessToken);
  return {
    profile: toProfile(result.user),
    accessToken: credential.accessToken,
    driveAccessToken: snapshot.driveAccessToken,
    youtubeAccessToken: snapshot.youtubeAccessToken,
  };
}

export function signInForDrive(loginHintEmail?: string): Promise<GoogleServiceSignInResult> {
  return signInForService('drive', loginHintEmail);
}

export function signInForYouTube(loginHintEmail?: string): Promise<GoogleServiceSignInResult> {
  return signInForService('youtube', loginHintEmail);
}

export function getDriveAccessToken(): string | null {
  return tokenStore.getToken('drive');
}

export function getYouTubeAccessToken(): string | null {
  return tokenStore.getToken('youtube');
}

export function clearDriveAccessToken(): void {
  tokenStore.clearToken('drive');
}

export function clearYouTubeAccessToken(): void {
  tokenStore.clearToken('youtube');
}

export async function signOutGoogle(): Promise<void> {
  tokenStore.clearAll();
  await auth.signOut();
}
