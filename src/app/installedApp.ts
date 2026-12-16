import { openLaunchedFile } from '../files/fileActions';
import { useUi } from '../store/uiStore';

/**
 * Flowbook as an installed app: it opens in its own window, works with no internet, and opens
 * .flowbook files double-clicked on the computer. The service worker (built into dist/sw.js
 * by scripts/service-worker.mjs) keeps a copy of the app for offline use.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
interface LaunchParams {
  files: readonly FileSystemHandle[];
}
declare global {
  interface Window {
    launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void };
  }
}

let installPrompt: BeforeInstallPromptEvent | null = null;

export function setUpInstalledApp() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as BeforeInstallPromptEvent;
    useUi.getState().set({ installable: true });
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    useUi.getState().set({ installable: false });
  });

  // A .flowbook file opened from the computer arrives here.
  window.launchQueue?.setConsumer(({ files }) => {
    const handle = files.find((f): f is FileSystemFileHandle => f.kind === 'file');
    if (handle) void openLaunchedFile(handle);
  });

  if (import.meta.env.PROD && 'serviceWorker' in navigator) void registerWorker();
}

/** Show the browser's install dialog. */
export async function installApp() {
  if (!installPrompt) return;
  await installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  if (outcome === 'accepted') useUi.getState().set({ installable: false });
  installPrompt = null;
}

async function registerWorker() {
  const base = import.meta.env.BASE_URL;
  const registration = await navigator.serviceWorker
    .register(`${base}sw.js`, { scope: base })
    .catch(() => null);
  if (!registration) return;
  // A worker waiting behind the one in charge is a new version, ready to load.
  const ready = () => {
    if (registration.waiting && navigator.serviceWorker.controller)
      useUi.getState().set({ updateReady: true });
  };
  ready();
  registration.addEventListener('updatefound', () => {
    registration.installing?.addEventListener('statechange', ready);
  });
  // Look for a new version now and then, for people who keep Flowbook open all day.
  setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
}

/** Load the new version: the waiting worker takes over, then the page reloads. */
export async function loadUpdate() {
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.waiting) return window.location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
    once: true,
  });
  registration.waiting.postMessage('update');
}
