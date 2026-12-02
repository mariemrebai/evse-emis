/**
 * État de la borne (session de recharge), rafraîchi périodiquement.
 * @returns {{session: object|null, error: object|null, refresh: () => Promise<void>}}
 *   session.status : 'idle' | 'waiting' | 'charging' | 'completed' | 'expired'
 */
import { useCallback, useEffect, useState } from 'react';
import { evseApi } from '../api/evseApi.js';

export function useSession(pollMs = 2000) {
  const [session, setSession] = useState(null); // null = chargement
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setSession(await evseApi.getSession());
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, pollMs);
    return () => clearInterval(timer);
  }, [refresh, pollMs]);

  return { session, error, refresh };
}

/** La borne est-elle occupée ? (session en attente, en cours ou terminée non libérée) */
export const isBusy = (session) => ['waiting', 'charging', 'completed'].includes(session?.status);
