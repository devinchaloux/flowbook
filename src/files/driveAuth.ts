import { GOOGLE_CLIENT_ID } from './driveConfig';

/**
 * Signing in to Google, from the browser alone. Google gives a key that lasts about an hour
 * and is kept in memory only. A new one needs a click, because Google shows its own window
 * (which closes by itself once the person has said yes before). So autosave never asks: it
 * stops, and the app bar offers to reconnect.
 *
 * Google's scripts load only when someone is about to use Drive.
 */

/** Only files made with Flowbook, or picked in it: never the rest of someone's Drive. */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ACCOUNT_KEY = 'flowbook.drive.account';

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(options: { prompt: string; login_hint?: string }): void;
}
interface GoogleAccounts {
  oauth2: {
    initTokenClient(config: {
      client_id: string;
      scope: string;
      callback: (response: TokenResponse) => void;
      error_callback: (error: { type: string }) => void;
    }): TokenClient;
  };
}
declare global {
  interface Window {
    google?: { accounts?: GoogleAccounts; picker?: unknown };
    gapi?: {
      load(name: string, options: { callback: () => void; onerror: () => void }): void;
    };
  }
}

/** Drive can't be used until the person signs in again. */
export class SignInNeededError extends Error {
  constructor() {
    super('Google Drive needs you to reconnect.');
    this.name = 'SignInNeededError';
  }
}

const scripts = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  let loading = scripts.get(src);
  if (!loading) {
    loading = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        // Try afresh next time, such as once the internet is back.
        scripts.delete(src);
        script.remove();
        reject(new Error('Flowbook couldn’t reach Google. Check your internet connection.'));
      };
      document.head.append(script);
    });
    scripts.set(src, loading);
  }
  return loading;
}

const loadSignIn = () => loadScript('https://accounts.google.com/gsi/client');

export async function loadPicker(): Promise<void> {
  await loadScript('https://apis.google.com/js/api.js');
  if (window.google?.picker) return;
  await new Promise<void>((resolve, reject) =>
    window.gapi!.load('picker', {
      callback: resolve,
      onerror: () => reject(new Error('Google’s file picker didn’t load. Try again.')),
    }),
  );
}

/**
 * Fetch Google's scripts ahead of a click. A browser allows the sign-in window only right
 * after one, so a slow download in between would get it blocked.
 */
export function prepareDrive(): void {
  loadSignIn().catch(() => undefined);
  loadPicker().catch(() => undefined);
}

let token: { value: string; expiresAt: number } | null = null;

/** The key for Google's services, or an error if the person has to sign in first. */
export function accessToken(): string {
  if (!isConnected()) throw new SignInNeededError();
  return token!.value;
}

/** Whether there's a key that lasts long enough to use. */
export function isConnected(): boolean {
  return !!token && Date.now() < token.expiresAt;
}

export function forgetToken(): void {
  token = null;
}

/** The account used last, so that reconnecting doesn't ask which one. */
export function driveAccount(): string | null {
  try {
    return localStorage.getItem(ACCOUNT_KEY);
  } catch {
    return null;
  }
}

export function rememberAccount(email: string): void {
  try {
    localStorage.setItem(ACCOUNT_KEY, email);
  } catch {
    // Private browsing: Google asks which account each time.
  }
}

let giveUp: (() => void) | null = null;

/** Show Google's sign-in window. Must be called from a click. False if the person closed it. */
export async function signIn({ chooseAccount = false } = {}): Promise<boolean> {
  if (!window.google?.accounts) await loadSignIn();
  giveUp?.(); // an earlier window that was left open
  return new Promise<boolean>((resolve, reject) => {
    giveUp = () => resolve(false);
    const client = window.google!.accounts!.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (response) => {
        if (response.error === 'access_denied') return resolve(false);
        if (response.error || !response.access_token) {
          const why = response.error_description || response.error || 'no reason given';
          return reject(new Error(`Google sign-in didn’t work: ${why}.`));
        }
        if (!response.scope?.split(' ').includes(SCOPE)) {
          return reject(
            new Error(
              'Flowbook wasn’t allowed to save to Google Drive. Try again, and leave the Google Drive box ticked.',
            ),
          );
        }
        // Stop using it a minute early, so that no request is caught out halfway.
        const seconds = Number(response.expires_in ?? 3600) - 60;
        token = { value: response.access_token, expiresAt: Date.now() + seconds * 1000 };
        resolve(true);
      },
      error_callback: ({ type }) => {
        if (type === 'popup_closed') return resolve(false);
        reject(
          new Error(
            type === 'popup_failed_to_open'
              ? 'The browser blocked Google’s sign-in window. Allow pop-ups for Flowbook, then try again.'
              : 'Google sign-in didn’t work. Try again.',
          ),
        );
      },
    });
    const account = chooseAccount ? null : driveAccount();
    client.requestAccessToken(
      account ? { prompt: '', login_hint: account } : { prompt: 'select_account' },
    );
  });
}
