/**
 * Suivi de la session de recharge de la borne `link` ({server, token}), rafraîchi toutes les `pollMs`
 * tant que l'application est visible (économie de batterie et de données).
 *
 * @returns {{
 *   session: object|null,   état actuel, ou dernier état connu si la session est finie
 *   ended: boolean,         la borne a été libérée (jeton plus valable)
 *   offline: boolean,       borne injoignable lors de la dernière tentative
 *   updatedAt: Date|null
 * }}
 */
import { useEffect, useRef, useState } from 'react';
import { fetchSession } from './api.js';
import { store } from './storage.js';

export function useChargeSession(link, { pollMs = 3000, onCompleted, onUpdate } = {}) {
  const token = link?.token;
  const [session, setSession] = useState(() => (token ? store.get('last') : null));
  const [ended, setEnded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const previous = useRef(session?.status ?? null);
  const completedRef = useRef(onCompleted);
  completedRef.current = onCompleted;
  const updateRef = useRef(onUpdate);
  updateRef.current = onUpdate;

  useEffect(() => {
    if (!token) return undefined;
    let timer = null;
    let cancelled = false;
    previous.current = store.get('last')?.status ?? null;

    const poll = async () => {
      clearTimeout(timer);
      try {
        const next = await fetchSession(link);
        if (cancelled) return;
        setOffline(false);
        setUpdatedAt(new Date());
        if (next) {
          if (next.status === 'completed' && ['waiting', 'charging'].includes(previous.current)) {
            completedRef.current?.(next);
          }
          previous.current = next.status;
          updateRef.current?.(next);
          setSession(next);
          setEnded(false);
          store.set('last', next);
        } else {
          setEnded(true); // on garde le dernier état connu pour le récapitulatif
          return; // plus rien à suivre
        }
      } catch {
        if (!cancelled) setOffline(true);
      }
      if (!cancelled && document.visibilityState === 'visible') timer = setTimeout(poll, pollMs);
    };

    const onVisible = () => document.visibilityState === 'visible' && poll();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', poll);
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', poll);
    };
  }, [token, pollMs]);

  return { session, ended, offline, updatedAt };
}
