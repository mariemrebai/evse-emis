/**
 * Notifications de fin de recharge et installation de la version web.
 *
 * Application Android : notification LOCALE programmée à l'heure de fin
 * estimée (reprogrammée à chaque mise à jour). Android l'affiche même si
 * l'application est fermée ou le téléphone verrouillé. Dès que l'application
 * constate la fin réelle, elle prévient immédiatement.
 *
 * Version web : notification affichée par la page tant qu'elle est ouverte.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNative } from './platform.js';
import { store } from './storage.js';

const END_ID = 1; // notification programmée (heure estimée)
const DONE_ID = 2; // notification immédiate (fin constatée)

async function localNotifications() {
  return (await import('@capacitor/local-notifications')).LocalNotifications;
}

export function useNotifications() {
  const webSupported = !isNative && typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
  const supported = isNative || webSupported;
  const [permission, setPermission] = useState(webSupported ? Notification.permission : 'prompt');
  const [optedIn, setOptedIn] = useState(() => store.get('notify', false));
  const scheduledAt = useRef(null);

  useEffect(() => {
    if (!isNative) return;
    localNotifications()
      .then((ln) => ln.checkPermissions())
      .then(({ display }) => setPermission(display === 'prompt-with-rationale' ? 'prompt' : display))
      .catch(() => {});
  }, []);

  const enable = useCallback(async () => {
    let result = 'denied';
    if (isNative) {
      result = (await (await localNotifications()).requestPermissions()).display;
    } else if (webSupported) {
      result = await Notification.requestPermission();
    }
    setPermission(result);
    setOptedIn(result === 'granted');
    store.set('notify', result === 'granted');
  }, [webSupported]);

  const enabled = supported && optedIn && permission === 'granted';

  /** Programme (ou décale) la notification à l'heure de fin estimée. Android uniquement. */
  const scheduleEnd = useCallback(
    async (at, title, body) => {
      if (!isNative || !enabled) return;
      if (scheduledAt.current && Math.abs(scheduledAt.current - at.getTime()) < 60_000) return; // inutile de reprogrammer
      if (at.getTime() - Date.now() < 30_000) return;
      scheduledAt.current = at.getTime();
      try {
        const ln = await localNotifications();
        await ln.cancel({ notifications: [{ id: END_ID }] });
        await ln.schedule({ notifications: [{ id: END_ID, title, body, schedule: { at, allowWhileIdle: true } }] });
      } catch {
        scheduledAt.current = null;
      }
    },
    [enabled],
  );

  const cancelAll = useCallback(async () => {
    scheduledAt.current = null;
    if (!isNative) return;
    try {
      await (await localNotifications()).cancel({ notifications: [{ id: END_ID }, { id: DONE_ID }] });
    } catch {
      /* rien à annuler */
    }
  }, []);

  /** Fin de recharge constatée : notification immédiate. */
  const notify = useCallback(
    async (title, body) => {
      navigator.vibrate?.([200, 100, 200]);
      if (!enabled) return;
      try {
        if (isNative) {
          const ln = await localNotifications();
          await ln.cancel({ notifications: [{ id: END_ID }] });
          scheduledAt.current = null;
          await ln.schedule({ notifications: [{ id: DONE_ID, title, body, schedule: { at: new Date(Date.now() + 500) } }] });
        } else {
          const registration = await navigator.serviceWorker.ready;
          await registration.showNotification(title, { body, icon: '/m/icon-192.png', badge: '/m/icon-192.png', tag: 'charge-complete' });
        }
      } catch {
        /* notification impossible : l'écran affiche déjà « Recharge terminée » */
      }
    },
    [enabled],
  );

  return { supported, enabled, denied: permission === 'denied', enable, notify, scheduleEnd, cancelAll };
}

/** Bouton « Installer » de la version web (Chrome / Android). */
export function useInstallPrompt() {
  const [prompt, setPrompt] = useState(null);
  useEffect(() => {
    if (isNative) return undefined;
    const onPrompt = (event) => {
      event.preventDefault();
      setPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);
  if (!prompt) return null;
  return async () => {
    prompt.prompt();
    await prompt.userChoice;
    setPrompt(null);
  };
}
